import ipaddr from "ipaddr.js";
import { webFetchError } from "./webfetch-errors.js";

const IPV4_BENCHMARK_NETWORK = ipaddr.parseCIDR("198.18.0.0/15") as [ipaddr.IPv4, number];
const SPECIAL_USE_IPV6_NETWORKS: Array<[ipaddr.IPv6, number]> = [
  ipaddr.parseCIDR("64:ff9b:1::/48") as [ipaddr.IPv6, number],
  ipaddr.parseCIDR("100::/64") as [ipaddr.IPv6, number],
  ipaddr.parseCIDR("2001:2::/48") as [ipaddr.IPv6, number],
  ipaddr.parseCIDR("2001:10::/28") as [ipaddr.IPv6, number],
  ipaddr.parseCIDR("2001:20::/28") as [ipaddr.IPv6, number],
];
const DNS64_WELL_KNOWN_PREFIX = [0x00, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0];

/** 开启内网访问后仍放行的 IPv4 / IPv6 地址类别；其余类别（链路本地、未指定、组播、保留等）继续拒绝。 */
const PRIVATE_NETWORK_IPV4_RANGES: ReadonlySet<string> = new Set(["loopback", "private"]);
const PRIVATE_NETWORK_IPV6_RANGES: ReadonlySet<string> = new Set(["loopback", "uniqueLocal"]);

const PRIVATE_NETWORK_SETTING_HINT =
  "需要读取本机或内网内容时，请改用文件工具或在终端中处理，或让用户在设置的联网工具里开启“允许网页抓取访问本机和内网”。";

/**
 * WebFetch 出站目标的放行选项。
 *
 * 调用方从会话运行时配置读取内网开关后传入；缺省按关闭处理，保持只访问公网的默认策略。
 */
export interface WebFetchEgressOptions {
  /**
   * 用户在设置里显式开启“允许网页抓取访问本机和内网”后为 true。
   * 只放行本机主机名、回环、私网和 IPv6 唯一本地地址；链路本地（含云元数据地址）、
   * 未指定、组播等保留地址仍然拒绝。
   */
  allowPrivateNetwork?: boolean;
}

export function assertWebFetchLiteralEgress(url: URL, options: WebFetchEgressOptions = {}): void {
  const hostname = normalizeHostname(url.hostname);
  const allowPrivateNetwork = options.allowPrivateNetwork === true;

  if (isLocalHostname(hostname)) {
    if (allowPrivateNetwork) return;

    // 拒绝回环与内网目标是出于安全考虑的默认策略；提示写明限制来源，
    // 避免用户和模型把它当成可重试的网络故障。
    throw webFetchError(
      "EgressBlocked",
      `WebFetch 不能访问本机或内网主机名（localhost、*.localhost）。这是出于安全考虑的限制，用于防止联网工具访问本机和内网服务；${PRIVATE_NETWORK_SETTING_HINT}`,
      {
        hostname,
        url: url.toString(),
      },
    );
  }

  // DNS preflight 在部分网络下 1s 内无法完成，会让公网 URL 在真实 fetch 前失败。
  // 当前只保留 URL 字面量层面的本地/私网目标阻断，不对普通域名做本地 DNS 解析。
  if (!isIpLiteral(hostname)) return;
  assertAllowedIpAddress(hostname, { allowPrivateNetwork, hostname, url });
}

/**
 * 判断 URL 是否指向本机或内网：localhost、*.localhost、*.local，不含点的内网主机名（如 wiki），
 * 以及回环、私网、唯一本地字面地址。开启内网访问后只有这类目标被放行，它们的 http 地址保持原协议，
 * 不升级为 https。
 */
export function isWebFetchPrivateNetworkTarget(url: URL): boolean {
  const hostname = normalizeHostname(url.hostname);
  if (hostname.length === 0) return false;
  if (isIpLiteral(hostname)) return isPrivateNetworkIpAddress(hostname);

  return isLocalHostname(hostname) || hostname.endsWith(".local") || !hostname.includes(".");
}

function assertAllowedIpAddress(
  address: string,
  context: { allowPrivateNetwork: boolean; hostname: string; url: URL },
): void {
  if (isPublicIpAddress(address)) return;
  if (context.allowPrivateNetwork && isPrivateNetworkIpAddress(address)) return;

  const message = context.allowPrivateNetwork
    ? "WebFetch 即使开启了内网访问，也不能访问链路本地、未指定、组播、运营商级 NAT 和其他保留地址（如 169.254.x、0.0.0.0、224.x、100.64.x 以及 IPv6 fe80::/10）。这是出于安全考虑的限制，用于防止联网工具访问云元数据等特殊服务；需要时请改用文件工具或在终端中处理。"
    : `WebFetch 不能访问本机、内网或保留地址（如 127.0.0.1、10.x、172.16–31.x、192.168.x、169.254.x 以及 IPv6 本地地址）。这是出于安全考虑的限制，用于防止联网工具访问本机和内网服务；${PRIVATE_NETWORK_SETTING_HINT}`;

  throw webFetchError("EgressBlocked", message, {
    address,
    hostname: context.hostname,
    url: context.url.toString(),
  });
}

function isPrivateNetworkIpAddress(address: string): boolean {
  const parsed = parseIpAddress(address);
  if (!parsed) return false;

  // IPv4 映射与 NAT64 写法先还原成 IPv4，再按同一组地址类别判断，避免用 IPv6 外壳绕过限制。
  const effectiveAddress = unwrapIpv6CarrierAddress(parsed) ?? parsed;
  if (isIpv4Address(effectiveAddress)) {
    return PRIVATE_NETWORK_IPV4_RANGES.has(effectiveAddress.range());
  }
  if (isIpv6Address(effectiveAddress)) {
    return PRIVATE_NETWORK_IPV6_RANGES.has(effectiveAddress.range());
  }
  return false;
}

function isPublicIpAddress(address: string): boolean {
  const parsed = parseIpAddress(address);
  if (!parsed) return false;

  const effectiveAddress = unwrapIpv6CarrierAddress(parsed) ?? parsed;
  if (isIpv4Address(effectiveAddress)) return isPublicIpv4(effectiveAddress);
  if (isIpv6Address(effectiveAddress)) return isPublicIpv6(effectiveAddress);
  return false;
}

function normalizeHostname(hostname: string): string {
  const trimmed = hostname.trim().toLowerCase();
  const withoutBrackets =
    trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;
  return withoutBrackets.endsWith(".") ? withoutBrackets.slice(0, -1) : withoutBrackets;
}

export function isWebFetchIpLiteral(hostname: string): boolean {
  return isIpLiteral(normalizeHostname(hostname));
}

function isIpLiteral(hostname: string): boolean {
  return ipaddr.isValid(hostname);
}

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost");
}

function parseIpAddress(address: string): ipaddr.IPv4 | ipaddr.IPv6 | undefined {
  try {
    return ipaddr.parse(normalizeHostname(address));
  } catch {
    return undefined;
  }
}

function unwrapIpv6CarrierAddress(address: ipaddr.IPv4 | ipaddr.IPv6): ipaddr.IPv4 | undefined {
  if (!isIpv6Address(address)) return undefined;
  if (address.isIPv4MappedAddress()) return address.toIPv4Address();

  // NAT64/DNS64 的 well-known prefix 会把 IPv4 私网地址编码成 IPv6；
  // 必须先还原低 32 位 IPv4 再套用同一套 public egress policy。
  const bytes = address.toByteArray();
  if (bytes.length !== 16) return undefined;
  if (!DNS64_WELL_KNOWN_PREFIX.every((byte, index) => bytes[index] === byte)) return undefined;
  return ipaddr.fromByteArray(bytes.slice(12)) as ipaddr.IPv4;
}

function isPublicIpv4(address: ipaddr.IPv4): boolean {
  if (address.match(IPV4_BENCHMARK_NETWORK)) return false;
  return address.range() === "unicast";
}

function isPublicIpv6(address: ipaddr.IPv6): boolean {
  // ipaddr.js 会把部分 special-use IPv6 前缀归类为 unicast；
  // WebFetch 的 public egress 边界需要显式排除这些非普通公网目标的地址段。
  if (SPECIAL_USE_IPV6_NETWORKS.some((network) => address.match(network))) return false;
  return address.range() === "unicast";
}

function isIpv4Address(address: ipaddr.IPv4 | ipaddr.IPv6): address is ipaddr.IPv4 {
  return address.kind() === "ipv4";
}

function isIpv6Address(address: ipaddr.IPv4 | ipaddr.IPv6): address is ipaddr.IPv6 {
  return address.kind() === "ipv6";
}
