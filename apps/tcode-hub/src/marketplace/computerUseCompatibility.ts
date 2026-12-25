import { createHash } from "node:crypto";
import type { PluginRecord } from "../store/plugins.js";
import type { ComputerUseCompatibility } from "../computerUseTypes.js";
export type { ComputerUseCompatibility } from "../computerUseTypes.js";

export const COMPUTER_USE_CAPABILITY_HEADER = "X-TCode-Plugin-Runtime";
export const LEGACY_COMPUTER_USE_SHA256 =
  "1d83c728bd7c3fc07d6f703ef58c97dd181929248358349dfe27e189239b9396";

interface ComputerUseRelease {
  readonly version: string;
  readonly modern: boolean;
  readonly minimumClientVersion: string;
  readonly electronVersion: string;
}

/**
 * Computer Use 已核验版本的单一发布表：版本白名单、发布清单校验和市场选包的门槛都在此维护。
 * 按发布先后排列；新增版本必须连同完整分发包一起核验后在这里登记，其它位置不再重复维护版本与门槛。
 */
const COMPUTER_USE_RELEASES: readonly ComputerUseRelease[] = [
  { version: "0.6.5", modern: false, minimumClientVersion: "0.0.11", electronVersion: "41.0.3" },
  { version: "0.6.6", modern: true, minimumClientVersion: "0.0.18", electronVersion: "44.7.0" },
  { version: "0.6.7", modern: true, minimumClientVersion: "0.0.18", electronVersion: "44.7.0" },
  { version: "0.6.8", modern: true, minimumClientVersion: "0.0.23", electronVersion: "44.7.0" },
];

const MODERN_SOURCE_INSTALLER_SHA256 =
  "41edab524e9636451ba9db3f4d78b68d166e5602401267a14e63317f89c43e48";
const MODERN_NATIVE_ADDON_SHA256 =
  "11f8bc9c053636fd7199a1e5802a82df652db6bf5ae232165bc530da7530b534";

function releaseFor(version: string): ComputerUseRelease | undefined {
  return COMPUTER_USE_RELEASES.find((release) => release.version === version);
}

/** 版本是否属于须核验 ZCode 3.17.2 来源的现代白名单。 */
export function isModernComputerUseVersion(version: string): boolean {
  return releaseFor(version)?.modern === true;
}

/**
 * 返回已登记的最高现代版本；传入客户端事实时只考虑最低客户端与 Electron 门槛均满足的版本。
 * 没有任何符合条件的现代版本登记时返回 undefined，由调用方决定是否回退旧包。
 */
export function latestModernComputerUse(
  find: (version: string) => PluginRecord | undefined,
  client?: { appVersion: string; electronVersion: string },
): PluginRecord | undefined {
  for (const release of [...COMPUTER_USE_RELEASES].reverse()) {
    if (!release.modern) continue;
    if (
      client &&
      (client.electronVersion !== release.electronVersion ||
        compareVersions(client.appVersion, release.minimumClientVersion) < 0)
    )
      continue;
    const record = find(release.version);
    if (record) return record;
  }
  return undefined;
}

/**
 * 发布边界：按单一发布表验证真实运行时清单、最低客户端与 Electron 声明、来源哈希及所有声明文件；
 * 任一约束不符即抛错，不能靠市场展示元数据声称兼容。
 */
export async function readComputerUseCompatibility(input: {
  version: string;
  readText(path: string): Promise<string>;
  hashFile(path: string): Promise<string>;
}): Promise<ComputerUseCompatibility> {
  const manifest = JSON.parse(await input.readText("computer-use-runtime.json"));
  const release = releaseFor(input.version);
  if (
    !release ||
    manifest.schemaVersion !== 1 ||
    manifest.pluginId !== "computer-use@tcode-hub" ||
    manifest.pluginVersion !== input.version ||
    manifest.platform !== "win32" ||
    manifest.arch !== "x64" ||
    manifest.minimumClientVersion !== release.minimumClientVersion ||
    manifest.electronVersion !== release.electronVersion ||
    !manifest.files ||
    typeof manifest.files !== "object" ||
    Array.isArray(manifest.files)
  )
    throw new Error("Computer Use 运行时版本或兼容声明不正确");
  if (
    release.modern &&
    (manifest.source?.installerSha256 !== MODERN_SOURCE_INSTALLER_SHA256 ||
      manifest.files[manifest.nativeAddon] !== MODERN_NATIVE_ADDON_SHA256)
  )
    throw new Error(`Computer Use ${input.version} 与已核验官方来源不符`);
  for (const key of ["runtimeEntry", "sdkEntry", "helperEntry", "nativeAddon"])
    if (typeof manifest[key] !== "string" || !Object.hasOwn(manifest.files, manifest[key]))
      throw new Error("Computer Use 运行时缺少必需入口");
  for (const [path, sha256] of Object.entries(manifest.files)) {
    if (
      !path ||
      path.includes("\\") ||
      path.startsWith("/") ||
      path
        .split("/")
        .some((part) => !part || part === "." || part === ".." || part.includes(":")) ||
      typeof sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(sha256) ||
      (await input.hashFile(path)) !== sha256
    )
      throw new Error(`Computer Use 运行时文件完整性不符：${path}`);
  }
  return {
    minimumClientVersion: release.minimumClientVersion,
    electronVersion: release.electronVersion,
    runtimeFingerprint: createHash("sha256").update(JSON.stringify(manifest)).digest("hex"),
  };
}

/**
 * Computer Use 发布请求与 Hub 已登记状态冲突：登记 0.6.5 之前发布现代版本、同版本不同字节、
 * 0.6.5 不是固定原字节。调用方调整上传顺序或内容即可消除，属于预期失败，管理接口据此返回 409。
 * Hub 自身的登记与包文件异常（旧 0.6.5 登记与真实 ZIP 不符、旧兼容包损坏）不使用本类型，
 * 仍按未预期故障处理，避免把数据故障误报成请求冲突。
 */
export class ComputerUsePublishConflictError extends Error {}

/** 原 0.6.5 只接受已发布原字节；新版本的不可变约束由版本记录所有者执行。 */
export function assertComputerUseArchiveIdentity(version: string, sha256: string): void {
  if (version === "0.6.5" && sha256 !== LEGACY_COMPUTER_USE_SHA256)
    throw new ComputerUsePublishConflictError(
      "Computer Use 0.6.5 必须使用原字节分发基线，不能重建覆盖",
    );
}

type CapabilityRequest =
  | { kind: "client"; appVersion: string; electronVersion: string }
  | { kind: "legacy" }
  | { kind: "unsupported" };

/** 解析能力头：先处理明确异构平台负能力，再返回可匹配发布表的宿主版本事实；缺失或畸形按旧端处理。 */
function parseCapabilityRequest(header: string | undefined): CapabilityRequest {
  if (!header || header.length > 1024) return { kind: "legacy" };
  let value;
  try {
    value = JSON.parse(header);
  } catch {
    return { kind: "legacy" };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { kind: "legacy" };
  // 远端/独立 CLI 没有 Electron 事实；已明确的平台负能力必须先于现代版本完整性判断。
  const knownPlatforms = [
    "win32",
    "darwin",
    "linux",
    "aix",
    "freebsd",
    "openbsd",
    "sunos",
    "android",
  ];
  const knownArchitectures = [
    "x64",
    "arm64",
    "ia32",
    "arm",
    "ppc",
    "ppc64",
    "s390",
    "s390x",
    "riscv64",
    "loong64",
    "mips",
    "mipsel",
  ];
  if (!knownPlatforms.includes(value.platform) || !knownArchitectures.includes(value.arch))
    return { kind: "legacy" };
  if (value.platform !== "win32" || value.arch !== "x64") return { kind: "unsupported" };
  if (
    typeof value.appVersion !== "string" ||
    !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value.appVersion) ||
    typeof value.electronVersion !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(value.electronVersion)
  )
    return { kind: "legacy" };
  return {
    kind: "client",
    appVersion: value.appVersion,
    electronVersion: value.electronVersion,
  };
}

function compareVersions(left: string, right: string): number {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * 能力头只用于包选择，不作为鉴权。明确异构平台不列出；Windows x64 客户端按发布表匹配门槛并取
 * 最高已登记现代版本；未命中现代版本时仅在登记为固定原字节 0.6.5 的情况下回退旧包。
 */
export function selectComputerUseVersion(
  header: string | undefined,
  legacy: PluginRecord | undefined,
  findModern: (version: string) => PluginRecord | undefined,
): PluginRecord | undefined {
  const request = parseCapabilityRequest(header);
  if (request.kind === "unsupported") return undefined;
  if (request.kind === "client") {
    const modern = latestModernComputerUse(findModern, request);
    if (modern) return modern;
  }
  return legacy?.version === "0.6.5" && legacy.sha256 === LEGACY_COMPUTER_USE_SHA256
    ? legacy
    : undefined;
}
