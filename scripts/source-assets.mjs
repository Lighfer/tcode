import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { OFFICIAL_CONTENT_PLUGIN_ASSETS } from "../packages/desktop/scripts/official-content-plugin-assets.mjs";
import { stripSourceMappingUrlComments } from "../packages/desktop/scripts/packaged-sourcemap-cleanup.mjs";

const defaultRepoRoot = resolve(import.meta.dirname, "..");
const computerUseDirectory = "apps/tcode-cli/dependencies/computer-use";
const offlinePluginsDirectory = "apps/tcode-cli/dependencies/offline-plugins";
const vendorDirectory = "apps/tcode-cli/packages/visualize-plugin/skills/visualize/assets/vendor";
const runtimeSourceFiles = [
  "packages/desktop/src/renderer/src/plugin-sandbox/genUiTweakRuntime.js",
  "packages/desktop/src/renderer/src/plugin-sandbox/genUiTweakRuntime.d.ts",
  "packages/desktop/src/renderer/src/plugin-sandbox/genUiTweakHelpers.js",
];

async function readAsset(repoRoot, relativePath) {
  try {
    return await readFile(resolve(repoRoot, relativePath));
  } catch (cause) {
    throw new Error(`固定资源不可用：${relativePath}，请从 Git 还原后重试`, { cause });
  }
}

function assertIntegrity(bytes, expected, name) {
  if (createHash("sha256").update(bytes).digest("hex") !== expected)
    throw new Error(`固定资源完整性校验失败：${name}`);
}

function assertPackStable(bytes, name) {
  if (!/\.(js|css)$/.test(name)) return;
  const source = bytes.toString("utf8");
  if (stripSourceMappingUrlComments(source) !== source)
    throw new Error(`固定资源含打包时会改写的映射注释，请同步固定快照与清单：${name}`);
}

/** 来源输入与已发布基线使用同一清单，不再从被忽略的历史产物猜测最新版本。 */
export async function resolveComputerUseArchive(kind, { repoRoot = defaultRepoRoot } = {}) {
  const manifest = JSON.parse(await readAsset(repoRoot, `${computerUseDirectory}/manifest.json`));
  const archive = manifest.archives?.[kind];
  if (
    manifest.schemaVersion !== 1 ||
    !archive ||
    !/^[a-zA-Z0-9.-]+\.zip$/.test(archive.file) ||
    !/^[a-f0-9]{64}$/.test(archive.sha256) ||
    !Number.isSafeInteger(archive.bytes) ||
    archive.bytes <= 0
  )
    throw new Error(`Computer Use 固定资源清单无效：${kind}`);
  const relativePath = `${computerUseDirectory}/${archive.file}`;
  const bytes = await readAsset(repoRoot, relativePath);
  if (bytes.length !== archive.bytes)
    throw new Error(`固定资源完整性校验失败（长度不符）：${relativePath}`);
  assertIntegrity(bytes, archive.sha256, relativePath);
  return { ...archive, path: resolve(repoRoot, relativePath) };
}

/**
 * Hub 离线插件只从固定清单取输入。准备脚本共用本入口，防止清空运行目录后依赖历史缓存，
 * 或在缺包时静默下载不同版本。清单中的相对文件名、长度和摘要必须全部可验证。
 */
export async function resolveOfflinePluginArchives({ repoRoot = defaultRepoRoot } = {}) {
  const manifest = JSON.parse(
    await readAsset(repoRoot, `${offlinePluginsDirectory}/manifest.json`),
  );
  if (
    manifest.schemaVersion !== 1 ||
    !Array.isArray(manifest.archives) ||
    manifest.archives.length === 0
  )
    throw new Error("Hub 离线插件固定资源清单无效");
  const names = new Set();
  const files = new Set();
  const result = [];
  for (const archive of manifest.archives) {
    if (
      !archive ||
      !/^[a-z0-9][a-z0-9._-]{0,127}$/.test(archive.name ?? "") ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(archive.version ?? "") ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(zip|whl|tgz)$/.test(archive.file ?? "") ||
      !/^[a-f0-9]{64}$/.test(archive.sha256 ?? "") ||
      !Number.isSafeInteger(archive.bytes) ||
      archive.bytes <= 0 ||
      typeof archive.license !== "string" ||
      !archive.license.trim() ||
      typeof archive.source !== "string" ||
      !archive.source.startsWith("https://") ||
      names.has(archive.name) ||
      files.has(archive.file)
    )
      throw new Error(`Hub 离线插件固定资源条目无效：${archive?.name ?? "未知"}`);
    names.add(archive.name);
    files.add(archive.file);
    const relativePath = `${offlinePluginsDirectory}/${archive.file}`;
    const bytes = await readAsset(repoRoot, relativePath);
    if (bytes.length !== archive.bytes)
      throw new Error(`固定资源完整性校验失败（长度不符）：${relativePath}`);
    assertIntegrity(bytes, archive.sha256, relativePath);
    result.push({ ...archive, path: resolve(repoRoot, relativePath) });
  }
  return result;
}

/** 只校验 Git 应提供的固定输入，不读取下载缓存，也不要求先安装 npm 依赖。 */
export async function verifySourceAssets({ repoRoot = defaultRepoRoot } = {}) {
  const lockfile = (await readAsset(repoRoot, "pnpm-lock.yaml")).toString("utf8");
  if (/^ {2}["']?\.codex-runtime\//m.test(lockfile))
    throw new Error("主锁文件包含临时运行目录，请将 QA 依赖独立管理，不纳入产品锁文件");
  for (const file of runtimeSourceFiles) await readAsset(repoRoot, file);
  let pluginSeedFiles = 0;
  for (const plugin of OFFICIAL_CONTENT_PLUGIN_ASSETS) {
    for (const file of plugin.requiredSeedPaths) {
      const relativePath = `${plugin.relativePath}/${file}`;
      const info = await stat(resolve(repoRoot, relativePath)).catch(() => undefined);
      if (!info?.isFile()) throw new Error(`内置插件固定资源缺失：${relativePath}`);
      pluginSeedFiles++;
    }
  }
  const manifest = JSON.parse(await readAsset(repoRoot, `${vendorDirectory}/manifest.json`));
  const vendorFiles = new Map();
  for (const resource of manifest.resources) {
    vendorFiles.set(resource.file, resource.sha256);
    vendorFiles.set(resource.licenseFile, resource.licenseSha256);
  }
  for (const [file, hash] of vendorFiles) {
    if (!/^[a-zA-Z0-9.-]+$/.test(file)) throw new Error(`离线库资源路径无效：${file}`);
    const relativePath = `${vendorDirectory}/${file}`;
    const bytes = await readAsset(repoRoot, relativePath);
    assertIntegrity(bytes, hash, relativePath);
    assertPackStable(bytes, relativePath);
  }
  const assetsDirectory = vendorDirectory.slice(0, -"/vendor".length);
  const runtimeManifest = JSON.parse(
    await readAsset(repoRoot, `${assetsDirectory}/runtime-manifest.json`),
  );
  for (const [file, record] of Object.entries(runtimeManifest.files)) {
    if (!/^[a-zA-Z0-9.-]+$/.test(file)) throw new Error(`静态运行时资源路径无效：${file}`);
    const relativePath = `${assetsDirectory}/${file}`;
    const bytes = await readAsset(repoRoot, relativePath);
    assertIntegrity(bytes, record.sha256, relativePath);
    assertPackStable(bytes, relativePath);
  }
  for (const kind of ["upstream", "distribution"])
    await resolveComputerUseArchive(kind, { repoRoot });
  const offlinePlugins = await resolveOfflinePluginArchives({ repoRoot });
  return {
    pluginSeedFiles,
    runtimeSourceFiles: runtimeSourceFiles.length,
    staticRuntimeFiles: Object.keys(runtimeManifest.files).length,
    vendorFiles: vendorFiles.size,
    computerUseArchives: 2,
    offlinePluginArchives: offlinePlugins.length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await verifySourceAssets();
  console.log(
    `固定资源检查通过：内置插件 ${result.pluginSeedFiles} 项，沙箱源码 ${result.runtimeSourceFiles} 项，离线库与许可证 ${result.vendorFiles} 项，Computer Use 归档 ${result.computerUseArchives} 份，Hub 离线插件输入 ${result.offlinePluginArchives} 份`,
  );
}
