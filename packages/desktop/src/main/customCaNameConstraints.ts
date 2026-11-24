import { isIP } from "node:net";
import { NameConstraints, type Certificate } from "pkijs";

const DNS_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

interface ParsedDnsSan {
  exact?: string;
  wildcardBase?: string;
}

function dnsConstraint(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.toLowerCase().replace(/\.$/, "");
  const domain = normalized.startsWith(".") ? normalized.slice(1) : normalized;
  return domain.length > 0 && domain.split(".").every((label) => DNS_LABEL_PATTERN.test(label))
    ? normalized
    : null;
}

/**
 * 解析证书 SAN 中的 dNSName。
 *
 * 与 NameConstraints 子树约束分开解析：允许左端单标签通配符（如 `*.intranet.corp`），
 * 拒绝裸 `*`、单标签通配符（如 `*.com`）、多星号、局部通配符（如 `a*.corp`）及前导点。
 */
function parseDnsSubjectAltName(value: unknown): ParsedDnsSan | null {
  if (typeof value !== "string") return null;
  const normalized = value.toLowerCase().replace(/\.$/, "");
  if (!normalized || normalized.startsWith(".")) return null;
  if (normalized.startsWith("*.")) {
    const base = normalized.slice(2);
    const labels = base.split(".");
    if (labels.length < 2 || !labels.every((label) => DNS_LABEL_PATTERN.test(label))) {
      return null;
    }
    return { wildcardBase: base };
  }
  if (!normalized.split(".").every((label) => DNS_LABEL_PATTERN.test(label))) {
    return null;
  }
  return { exact: normalized };
}

function isSingleLabelSubdomain(candidate: string, baseDomain: string): boolean {
  if (!candidate.endsWith(`.${baseDomain}`)) return false;
  const prefix = candidate.slice(0, -(baseDomain.length + 1));
  return prefix.length > 0 && !prefix.includes(".");
}

function matchesPermittedDnsName(san: ParsedDnsSan, allowedConstraint: string): boolean {
  const constraintDomain = allowedConstraint.startsWith(".")
    ? allowedConstraint.slice(1)
    : allowedConstraint;
  if (san.wildcardBase) {
    // `*.b` 代表 `<label>.b`；只有当 `b` 本身等于或位于 `constraintDomain` 之下时，
    // 通配符所覆盖的所有单标签主机才全部落入允许子树（含 `.domain` 与 `domain` 两种语义）。
    return (
      san.wildcardBase === constraintDomain || san.wildcardBase.endsWith(`.${constraintDomain}`)
    );
  }
  const exact = san.exact!;
  return allowedConstraint.startsWith(".")
    ? exact.endsWith(allowedConstraint)
    : exact === allowedConstraint || exact.endsWith(`.${allowedConstraint}`);
}

function matchesExcludedDnsName(san: ParsedDnsSan, excludedConstraint: string): boolean {
  const constraintDomain = excludedConstraint.startsWith(".")
    ? excludedConstraint.slice(1)
    : excludedConstraint;
  if (san.wildcardBase) {
    // 1. 通配符基域自身落入排除子树（`*.example.com` 撞上 `example.com` / `.example.com` / `corp`）。
    if (
      san.wildcardBase === constraintDomain ||
      san.wildcardBase.endsWith(`.${constraintDomain}`)
    ) {
      return true;
    }
    // 2. 排除的精确域名正好是通配符可匹配的单标签子域（`*.example.com` 覆盖 `secret.example.com`）。
    return (
      !excludedConstraint.startsWith(".") &&
      isSingleLabelSubdomain(constraintDomain, san.wildcardBase)
    );
  }
  const exact = san.exact!;
  return excludedConstraint.startsWith(".")
    ? exact.endsWith(excludedConstraint)
    : exact === excludedConstraint || exact.endsWith(`.${excludedConstraint}`);
}

function matchesIpNameConstraint(name: unknown, constraint: unknown): boolean {
  const address: Uint8Array | undefined = (name as { valueBlock?: { valueHexView?: Uint8Array } })
    ?.valueBlock?.valueHexView;
  const range: Uint8Array | undefined = (
    constraint as { valueBlock?: { valueHexView?: Uint8Array } }
  )?.valueBlock?.valueHexView;
  return Boolean(
    address &&
    range &&
    (address.length === 4 || address.length === 16) &&
    range.length === address.length * 2 &&
    address.every(
      (byte, index) =>
        (byte & range[index + address.length]!) ===
        (range[index]! & range[index + address.length]!),
    ),
  );
}

/**
 * 对已验证证书路径逐级独立校验 NameConstraints。
 * 每级 CA 约束所有后代 SAN：级内 OR、级间 AND，且未支持的名称形式或距离一律失败关闭。
 */
export function verifyPathNameConstraints(path: readonly Certificate[], hostname: string): boolean {
  for (let issuerIndex = 1; issuerIndex < path.length; issuerIndex += 1) {
    const extension = path[issuerIndex]!.extensions?.find((item) => item.extnID === "2.5.29.30");
    if (!extension) continue;
    const constraints = extension.parsedValue;
    if (!(constraints instanceof NameConstraints) || "parsingError" in constraints) return false;
    const permitted = constraints.permittedSubtrees ?? [];
    const excluded = constraints.excludedSubtrees ?? [];
    if (permitted.length + excluded.length === 0) return false;

    for (const subtree of [...permitted, ...excluded]) {
      if ((subtree.minimum ?? 0) !== 0 || subtree.maximum !== undefined) return false;
      if (subtree.base.type === 2) {
        if (!dnsConstraint(subtree.base.value)) return false;
      } else if (subtree.base.type === 7) {
        const bytes = subtree.base.value?.valueBlock?.valueHexView;
        if (!(bytes instanceof Uint8Array) || (bytes.length !== 8 && bytes.length !== 32)) {
          return false;
        }
      } else {
        return false;
      }
    }

    for (let subjectIndex = 0; subjectIndex < issuerIndex; subjectIndex += 1) {
      const subject = path[subjectIndex]!;
      if (subjectIndex > 0 && subject.subject.isEqual(subject.issuer)) continue;
      const names = subject.extensions?.find((item) => item.extnID === "2.5.29.17")?.parsedValue
        ?.altNames;
      if (names !== undefined && !Array.isArray(names)) return false;
      // 受约束的叶证书必须提供可核对的 SAN，禁止回退 CN 或含非法通配符/前导点伪匹配。
      if (
        subjectIndex === 0 &&
        (!names?.some((name: { type: number }) => name.type === (isIP(hostname) ? 7 : 2)) ||
          names.some(
            (name: { type: number; value: unknown }) =>
              name.type === 2 && !parseDnsSubjectAltName(name.value),
          ))
      ) {
        return false;
      }
      for (const name of names ?? []) {
        const allowed = permitted.filter((subtree) => subtree.base.type === name.type);
        if (name.type === 2) {
          const san = parseDnsSubjectAltName(name.value);
          if (!san) return false;
          if (
            excluded.some((subtree) => {
              if (subtree.base.type !== 2) return false;
              const constraint = dnsConstraint(subtree.base.value);
              return !constraint || matchesExcludedDnsName(san, constraint);
            })
          ) {
            return false;
          }
          if (
            allowed.length > 0 &&
            !allowed.some((subtree) => {
              const constraint = dnsConstraint(subtree.base.value);
              return Boolean(constraint && matchesPermittedDnsName(san, constraint));
            })
          ) {
            return false;
          }
          continue;
        }

        if (
          excluded.some(
            (subtree) =>
              subtree.base.type === name.type &&
              matchesIpNameConstraint(name.value, subtree.base.value),
          )
        ) {
          return false;
        }
        if (
          allowed.length > 0 &&
          !allowed.some((subtree) => matchesIpNameConstraint(name.value, subtree.base.value))
        ) {
          return false;
        }
      }
    }
  }
  return true;
}
