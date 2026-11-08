import { createHash } from "node:crypto";
import type { PluginRecord } from "../store/plugins.js";
import type { ComputerUseCompatibility } from "../computerUseTypes.js";
export type { ComputerUseCompatibility } from "../computerUseTypes.js";

export const COMPUTER_USE_CAPABILITY_HEADER = "X-TCode-Plugin-Runtime";
export const LEGACY_COMPUTER_USE_SHA256 =
  "1d83c728bd7c3fc07d6f703ef58c97dd181929248358349dfe27e189239b9396";

/**
 * 现代客户端（0.0.18 起、Electron 44.7.0）可用的 Computer Use 版本，按发布先后排列。
 * 白名单而不是版本范围：每个版本都要连同清单字段一起核验后才加入，避免未核验的包被选中。
 */
const MODERN_COMPUTER_USE_VERSIONS: readonly string[] = ["0.6.6", "0.6.7"];

export function isModernComputerUseVersion(version: string): boolean {
  return MODERN_COMPUTER_USE_VERSIONS.includes(version);
}

/** 返回已登记的最新现代版本；没有任何现代版本登记时为 undefined。 */
export function latestModernComputerUse(
  find: (version: string) => PluginRecord | undefined,
): PluginRecord | undefined {
  for (const version of [...MODERN_COMPUTER_USE_VERSIONS].reverse()) {
    const record = find(version);
    if (record) return record;
  }
  return undefined;
}

/** 发布边界：验证真实运行时清单与所有声明文件，不能靠市场展示元数据声称兼容。 */
export async function readComputerUseCompatibility(input: {
  version: string;
  readText(path: string): Promise<string>;
  hashFile(path: string): Promise<string>;
}): Promise<ComputerUseCompatibility> {
  const manifest = JSON.parse(await input.readText("computer-use-runtime.json"));
  const expected =
    input.version === "0.6.5"
      ? { minimumClientVersion: "0.0.11", electronVersion: "41.0.3" }
      : isModernComputerUseVersion(input.version)
        ? { minimumClientVersion: "0.0.18", electronVersion: "44.7.0" }
        : undefined;
  if (
    !expected ||
    manifest.schemaVersion !== 1 ||
    manifest.pluginId !== "computer-use@tcode-hub" ||
    manifest.pluginVersion !== input.version ||
    manifest.platform !== "win32" ||
    manifest.arch !== "x64" ||
    manifest.minimumClientVersion !== expected.minimumClientVersion ||
    manifest.electronVersion !== expected.electronVersion ||
    !manifest.files ||
    typeof manifest.files !== "object" ||
    Array.isArray(manifest.files)
  )
    throw new Error("Computer Use 运行时版本或兼容声明不正确");
  if (
    isModernComputerUseVersion(input.version) &&
    (manifest.source?.installerSha256 !==
      "41edab524e9636451ba9db3f4d78b68d166e5602401267a14e63317f89c43e48" ||
      manifest.files[manifest.nativeAddon] !==
        "11f8bc9c053636fd7199a1e5802a82df652db6bf5ae232165bc530da7530b534")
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
    ...expected,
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

function modernRuntime(header: string | undefined): "modern" | "legacy" | "unsupported" {
  if (!header || header.length > 1024) return "legacy";
  let value;
  try {
    value = JSON.parse(header);
  } catch {
    return "legacy";
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return "legacy";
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
    return "legacy";
  if (value.platform !== "win32" || value.arch !== "x64") return "unsupported";
  if (
    typeof value.appVersion !== "string" ||
    !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value.appVersion) ||
    typeof value.electronVersion !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(value.electronVersion)
  )
    return "legacy";
  const [major, minor, patch] = value.appVersion.split(".").map(Number);
  const newClient = major > 0 || minor > 0 || patch >= 18;
  return newClient && value.electronVersion === "44.7.0" ? "modern" : "legacy";
}

/** 能力头只用于包选择，不作为鉴权；缺失信息按真实旧端处理，明确异构平台不误投。 */
export function selectComputerUseVersion(
  header: string | undefined,
  legacy: PluginRecord | undefined,
  modern: PluginRecord | undefined,
): PluginRecord | undefined {
  const runtime = modernRuntime(header);
  if (runtime === "unsupported") return undefined;
  if (runtime === "modern" && modern) return modern;
  return legacy?.version === "0.6.5" && legacy.sha256 === LEGACY_COMPUTER_USE_SHA256
    ? legacy
    : undefined;
}
