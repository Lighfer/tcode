import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep, win32 } from "node:path";

export const COMPUTER_USE_HUB_PLUGIN_ID = "computer-use@tcode-hub";

export async function resolveInstalledComputerUseRuntime(options) {
  const root = options?.pluginRoot;
  if (typeof root !== "string" || !isAbsolute(root))
    throw new Error("Computer Use 安装目录必须是绝对路径");
  if (
    (options.platform ?? process.platform) !== "win32" ||
    (options.arch ?? process.arch) !== "x64"
  )
    throw new Error("Computer Use 插件仅支持 Windows x64");
  const rootStat = await lstat(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
    throw new Error("Computer Use 安装目录无效");
  const physicalRoot = await realpath(root);
  const manifestPath = await containedFile(physicalRoot, "computer-use-runtime.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (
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
    throw new Error("Computer Use 运行时清单不兼容");
  if (!versionAtLeast(options.clientVersion ?? "0.0.11", manifest.minimumClientVersion))
    throw new Error("Computer Use 所需客户端版本不满足");
  if ((options.electronVersion ?? process.versions.electron) !== manifest.electronVersion)
    throw new Error("Computer Use 插件与 Electron 版本不兼容");
  for (const key of ["runtimeEntry", "sdkEntry", "helperEntry", "nativeAddon"]) {
    canonicalPath(manifest[key]);
    if (!/^[a-f0-9]{64}$/.test(manifest.files[manifest[key]] ?? ""))
      throw new Error("Computer Use 必需入口未声明完整性哈希");
  }
  for (const [path, hash] of Object.entries(manifest.files)) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Computer Use 文件完整性清单无效");
    const bytes = await readFile(await containedFile(physicalRoot, path));
    if (createHash("sha256").update(bytes).digest("hex") !== hash)
      throw new Error(`Computer Use 文件完整性校验失败：${path}`);
  }
  const plugin = JSON.parse(
    await readFile(await containedFile(physicalRoot, ".tcode-plugin/plugin.json"), "utf8"),
  );
  if (plugin.name !== "computer-use" || plugin.version !== manifest.pluginVersion)
    throw new Error("Computer Use 插件与运行时版本不一致");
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
    fingerprint: createHash("sha256").update(JSON.stringify(manifest)).digest("hex"),
  });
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
    throw new Error("Computer Use 运行时文件路径无效");
}
async function containedFile(root, path) {
  canonicalPath(path);
  const candidate = resolve(root, path);
  const stats = await lstat(candidate);
  if (!stats.isFile() || stats.isSymbolicLink())
    throw new Error("Computer Use 文件路径必须指向普通文件");
  const physical = await realpath(candidate);
  const rel = relative(root, physical);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw new Error("Computer Use 文件路径超出安装目录");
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
