import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep, win32 } from "node:path";

export const COMPUTER_USE_HUB_PLUGIN_ID = "computer-use@tcode-hub";

/**
 * 已安装运行时校验失败时抛出的错误，携带稳定的原因码。
 * 设置页按原因码选择本地化文案，调用方不得靠匹配提示文本归类；
 * 原因码集合与触发条件见 computer-use-plugin.spec.md。
 */
export class ComputerUseRuntimeError extends Error {
  constructor(code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ComputerUseRuntimeError";
    this.code = code;
    // details 只放版本事实，不放本机路径。
    if (options.details) this.details = Object.freeze({ ...options.details });
  }
}

/** 只按名称与原因码识别：Host 打包后可能同时存在多份本模块副本，instanceof 不可靠。 */
export function isComputerUseRuntimeError(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    value.name === "ComputerUseRuntimeError" &&
    typeof value.code === "string"
  );
}

export async function resolveInstalledComputerUseRuntime(options) {
  const root = options?.pluginRoot;
  if (typeof root !== "string" || !isAbsolute(root))
    throw new ComputerUseRuntimeError("package_invalid", "Computer Use 安装目录必须是绝对路径");
  if (
    (options.platform ?? process.platform) !== "win32" ||
    (options.arch ?? process.arch) !== "x64"
  )
    throw new ComputerUseRuntimeError(
      "platform_unsupported",
      "Computer Use 插件仅支持 Windows x64",
    );
  const rootStat = await readInstalledFile(() => lstat(root));
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
    throw new ComputerUseRuntimeError("package_invalid", "Computer Use 安装目录无效");
  const physicalRoot = await readInstalledFile(() => realpath(root));
  const manifestPath = await containedFile(physicalRoot, "computer-use-runtime.json");
  const manifest = parseJson(
    await readInstalledFile(() => readFile(manifestPath, "utf8")),
    "manifest_incompatible",
    "Computer Use 运行时清单不兼容",
  );
  if (
    !manifest ||
    typeof manifest !== "object" ||
    manifest.schemaVersion !== 1 ||
    manifest.pluginId !== COMPUTER_USE_HUB_PLUGIN_ID ||
    manifest.platform !== "win32" ||
    manifest.arch !== "x64" ||
    !isVersion(manifest.pluginVersion) ||
    !isVersion(manifest.minimumClientVersion) ||
    typeof manifest.files !== "object" ||
    !manifest.files ||
    Array.isArray(manifest.files)
  )
    throw new ComputerUseRuntimeError("manifest_incompatible", "Computer Use 运行时清单不兼容");
  if (!versionAtLeast(options.clientVersion ?? "0.0.11", manifest.minimumClientVersion))
    throw new ComputerUseRuntimeError(
      "client_version_unsupported",
      "Computer Use 所需客户端版本不满足",
      {
        details: {
          pluginVersion: manifest.pluginVersion,
          minimumClientVersion: manifest.minimumClientVersion,
        },
      },
    );
  const fingerprint = createHash("sha256").update(JSON.stringify(manifest)).digest("hex");
  const electronVersion = options.electronVersion ?? process.versions.electron;
  // 固定旧分发基线已在 Electron 44.7 实加载；只接受这份完整清单，不能扩大为版本范围。
  const legacyCompatible =
    manifest.pluginVersion === "0.6.5" &&
    manifest.electronVersion === "41.0.3" &&
    electronVersion === "44.7.0" &&
    fingerprint === "af98abc1a9b64be9b555487e78ff0ed9615468d07448fcfd88235fcb36d4829c";
  if (electronVersion !== manifest.electronVersion && !legacyCompatible)
    throw new ComputerUseRuntimeError(
      "electron_incompatible",
      "Computer Use 插件与 Electron 版本不兼容",
      {
        details: {
          pluginVersion: manifest.pluginVersion,
          // 清单缺少该字段时不编造，设置页会退回通用说明。
          ...(typeof manifest.electronVersion === "string"
            ? { requiredElectronVersion: manifest.electronVersion }
            : {}),
        },
      },
    );
  for (const key of ["runtimeEntry", "sdkEntry", "helperEntry", "nativeAddon"]) {
    canonicalPath(manifest[key]);
    if (!/^[a-f0-9]{64}$/.test(manifest.files[manifest[key]] ?? ""))
      throw new ComputerUseRuntimeError(
        "integrity_failed",
        "Computer Use 必需入口未声明完整性哈希",
      );
  }
  for (const [path, hash] of Object.entries(manifest.files)) {
    if (!/^[a-f0-9]{64}$/.test(hash))
      throw new ComputerUseRuntimeError("integrity_failed", "Computer Use 文件完整性清单无效");
    const file = await containedFile(physicalRoot, path);
    const bytes = await readInstalledFile(() => readFile(file));
    if (createHash("sha256").update(bytes).digest("hex") !== hash)
      throw new ComputerUseRuntimeError(
        "integrity_failed",
        `Computer Use 文件完整性校验失败：${path}`,
      );
  }
  const pluginPath = await containedFile(physicalRoot, ".tcode-plugin/plugin.json");
  const plugin = parseJson(
    await readInstalledFile(() => readFile(pluginPath, "utf8")),
    "package_invalid",
    "Computer Use 插件描述无法解析",
  );
  if (!plugin || typeof plugin !== "object" || plugin.name !== "computer-use")
    throw new ComputerUseRuntimeError("package_invalid", "Computer Use 插件描述名称不符");
  if (plugin.version !== manifest.pluginVersion)
    throw new ComputerUseRuntimeError("version_mismatch", "Computer Use 插件与运行时版本不一致");
  return Object.freeze({
    pluginId: manifest.pluginId,
    pluginVersion: manifest.pluginVersion,
    minimumClientVersion: manifest.minimumClientVersion,
    pluginRoot: physicalRoot,
    platform: "win32",
    arch: "x64",
    electronVersion: manifest.electronVersion,
    runtimeEntry: resolve(physicalRoot, manifest.runtimeEntry),
    sdkEntry: resolve(physicalRoot, manifest.sdkEntry),
    helperEntry: resolve(physicalRoot, manifest.helperEntry),
    nativeAddon: resolve(physicalRoot, manifest.nativeAddon),
    fingerprint,
  });
}

/**
 * 文件系统读取失败统一归为 package_unavailable。
 * 原始错误带本机路径，只保留在 cause，不进入提示文本与版本事实。
 */
async function readInstalledFile(operation) {
  try {
    return await operation();
  } catch (error) {
    if (isComputerUseRuntimeError(error)) throw error;
    throw new ComputerUseRuntimeError(
      "package_unavailable",
      "Computer Use 安装文件缺失或无法读取",
      { cause: error },
    );
  }
}

function parseJson(text, code, message) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new ComputerUseRuntimeError(code, message, { cause: error });
  }
}

function canonicalPath(path) {
  if (
    typeof path !== "string" ||
    !path ||
    path.includes("\\") ||
    win32.isAbsolute(path) ||
    isAbsolute(path) ||
    path
      .split("/")
      .some(
        (part) =>
          !part || part === "." || part === ".." || part.includes(":") || part.includes("\0"),
      )
  )
    throw new ComputerUseRuntimeError("package_invalid", "Computer Use 运行时文件路径无效");
}
async function containedFile(root, path) {
  canonicalPath(path);
  const candidate = resolve(root, path);
  const stats = await readInstalledFile(() => lstat(candidate));
  if (!stats.isFile() || stats.isSymbolicLink())
    throw new ComputerUseRuntimeError("package_invalid", "Computer Use 文件路径必须指向普通文件");
  const physical = await readInstalledFile(() => realpath(candidate));
  const rel = relative(root, physical);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw new ComputerUseRuntimeError("package_invalid", "Computer Use 文件路径超出安装目录");
  return physical;
}
function isVersion(value) {
  return typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value);
}
function versionAtLeast(actual, minimum) {
  if (!isVersion(actual)) return false;
  const a = actual.split(".").map(Number);
  const b = minimum.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}
