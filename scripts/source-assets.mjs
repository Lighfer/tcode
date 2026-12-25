import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { OFFICIAL_CONTENT_PLUGIN_ASSETS } from "../packages/desktop/scripts/official-content-plugin-assets.mjs";
import { stripSourceMappingUrlComments } from "../packages/desktop/scripts/packaged-sourcemap-cleanup.mjs";

const defaultRepoRoot = resolve(import.meta.dirname, "..");
const computerUseDirectory = "apps/tcode-cli/dependencies/computer-use";
/** 原版重建输入和四份不可覆盖的 Computer Use 分发基线。 */
const computerUseArchiveKinds = [
  "upstream",
  "distribution",
  "distributionNext",
  "distributionRepair",
  "distributionProjection",
];
const offlinePluginsDirectory = "apps/tcode-cli/dependencies/offline-plugins";
const hubSkillsDirectory = "apps/tcode-cli/dependencies/hub-skills";
const nodeRuntimeDirectory = "apps/tcode-cli/dependencies/node-runtime";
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
  return {
    ...archive,
    ...(kind === "upstream" ? { source: manifest.source } : {}),
    path: resolve(repoRoot, relativePath),
  };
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

/** Hub默认用Git固定技能输入；显式覆盖仍沿同一包/proof完整性边界。 */
export async function resolveBundledHubSkills({ repoRoot = defaultRepoRoot, source } = {}) {
  const directory = resolve(source ?? resolve(repoRoot, hubSkillsDirectory));
  const proofBytes = await readFile(resolve(directory, "verification.json"));
  const proof = JSON.parse(proofBytes.toString("utf8"));
  const manifest = source
    ? undefined
    : JSON.parse(await readAsset(repoRoot, `${hubSkillsDirectory}/manifest.json`));
  if (
    manifest &&
    (manifest.schemaVersion !== 1 ||
      manifest.archives?.length !== 2 ||
      !Array.isArray(manifest.licenses) ||
      manifest.licenses.length === 0)
  )
    throw new Error("Hub 随包技能固定清单无效");
  if (manifest) {
    assertIntegrity(proofBytes, manifest.verificationSha256, "Hub 技能离线执行记录");
    for (const license of manifest.licenses) {
      if (
        !/^[A-Za-z0-9.-]+\.txt$/.test(license.file ?? "") ||
        !/^[a-f0-9]{64}$/.test(license.sha256 ?? "") ||
        !Number.isSafeInteger(license.bytes) ||
        license.bytes <= 0
      )
        throw new Error("Hub 技能许可证清单无效");
      const bytes = await readAsset(repoRoot, `${hubSkillsDirectory}/${license.file}`);
      if (bytes.length !== license.bytes)
        throw new Error(`Hub 技能许可证长度不符：${license.file}`);
      assertIntegrity(bytes, license.sha256, license.file);
    }
  }
  const result = [];
  for (const id of ["archify", "ui-ux-pro-max"]) {
    const record = manifest?.archives.find((item) => item.id === id);
    const file = `${id}.tcode-skill`;
    if (
      manifest &&
      (!record ||
        record.file !== file ||
        !Number.isSafeInteger(record.bytes) ||
        record.bytes <= 0 ||
        !/^[a-f0-9]{64}$/.test(record.sha256 ?? "") ||
        !/^[a-f0-9]{40}$/.test(record.source?.commit ?? "") ||
        typeof record.source?.repository !== "string" ||
        !record.source.repository.startsWith("https://github.com/") ||
        typeof record.version !== "string" ||
        !record.version ||
        typeof record.license !== "string" ||
        !record.license)
    )
      throw new Error(`Hub 技能固定输入无效：${id}`);
    const evidence = proof?.[id];
    if (
      !/^[a-f0-9]{64}$/.test(evidence?.sha256 ?? "") ||
      evidence.offlineExecution !== true ||
      evidence.originalFilesUnchanged !== true
    )
      throw new Error(`技能 ${id} 缺少当前包的离线实测证明`);
    const bytes = await readFile(resolve(directory, file));
    if (record && (bytes.length !== record.bytes || evidence.sha256 !== record.sha256))
      throw new Error(`Hub 技能固定输入长度或proof摘要不符：${id}`);
    assertIntegrity(bytes, evidence.sha256, file);
    result.push({
      id,
      path: resolve(directory, file),
      sha256: evidence.sha256,
      bytes: bytes.length,
    });
  }
  return result;
}

/** 随包 npm 是固定产品输入，独立于开发工具链及普通 npm 缓存。 */
export async function resolveBundledNpmArchive({ repoRoot = defaultRepoRoot } = {}) {
  const manifest = JSON.parse(await readAsset(repoRoot, `${nodeRuntimeDirectory}/manifest.json`));
  if (
    manifest.schemaVersion !== 1 ||
    manifest.name !== "npm" ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
    manifest.file !== `npm-${manifest.version}.tgz` ||
    manifest.source !== `https://registry.npmjs.org/npm/-/${manifest.file}` ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
    !/^sha512-[A-Za-z0-9+/]{86}==$/.test(manifest.integrity) ||
    !Number.isSafeInteger(manifest.bytes) ||
    manifest.bytes <= 0 ||
    typeof manifest.license !== "string" ||
    !manifest.license.trim()
  )
    throw new Error("随包 npm 固定输入清单无效");
  const relativePath = `${nodeRuntimeDirectory}/${manifest.file}`;
  const bytes = await readAsset(repoRoot, relativePath);
  if (bytes.length !== manifest.bytes) throw new Error("随包 npm 固定输入长度不符");
  assertIntegrity(bytes, manifest.sha256, relativePath);
  if (`sha512-${createHash("sha512").update(bytes).digest("base64")}` !== manifest.integrity)
    throw new Error("随包 npm 官方完整性摘要不符");
  return { ...manifest, path: resolve(repoRoot, relativePath) };
}

/** 解析Git固定的远端Node声明；普通下载缓存不属于此门禁的隐式输入。 */
export async function resolveRemoteNodeDistributions({ repoRoot = defaultRepoRoot } = {}) {
  const manifest = JSON.parse(
    await readAsset(repoRoot, "third-party/runtime/remote-node-distributions.json"),
  );
  const mise = (await readAsset(repoRoot, "mise.toml")).toString("utf8");
  const pinned = mise.match(/^\s*node\s*=\s*"([0-9.]+)"/m)?.[1];
  const version = `v${pinned}`;
  const targets = new Set(["linux-arm64", "linux-x64", "darwin-arm64", "darwin-x64"]);
  if (
    manifest.schemaVersion !== 1 ||
    manifest.version !== version ||
    manifest.checksumSource !== `https://nodejs.org/dist/${version}/SHASUMS256.txt` ||
    !Array.isArray(manifest.distributions) ||
    manifest.distributions.length !== targets.size ||
    manifest.licenseFile !== `third-party/runtime/node-${pinned}-LICENSE.txt`
  )
    throw new Error("远端Node固定声明无效或与mise版本不一致");
  assertIntegrity(
    await readAsset(repoRoot, manifest.licenseFile),
    manifest.licenseSha256,
    "远端Node许可证",
  );
  for (const item of manifest.distributions) {
    const file = `node-${version}-${item.platformArch}.tar.gz`;
    if (
      !targets.delete(item.platformArch) ||
      item.version !== version ||
      item.file !== file ||
      item.url !== `https://nodejs.org/dist/${version}/${file}` ||
      item.binaryPath !== `node-${version}-${item.platformArch}/bin/node` ||
      ![item.sha256, item.binarySha256].every((hash) => /^[a-f0-9]{64}$/.test(hash)) ||
      ![item.bytes, item.binaryBytes].every((bytes) => Number.isSafeInteger(bytes) && bytes > 0)
    )
      throw new Error("远端Node目标或完整性声明无效");
  }
  return manifest.distributions;
}

/** 验证明确准备的远端Node归档/二进制；不下载、不重命名或执行输入。 */
export function assertRemoteNodeBytes(bytes, distribution, kind = "archive") {
  const binary = kind === "binary";
  if (bytes.length !== (binary ? distribution.binaryBytes : distribution.bytes))
    throw new Error(`远端Node${binary ? "二进制" : "归档"}长度不符：${distribution.platformArch}`);
  assertIntegrity(
    bytes,
    binary ? distribution.binarySha256 : distribution.sha256,
    `远端Node${binary ? "二进制" : "归档"}/${distribution.platformArch}`,
  );
}

/** 只校验 Git 应提供的固定输入，不读取下载缓存，也不要求先安装 npm 依赖。 */
export async function verifySourceAssets({ repoRoot = defaultRepoRoot } = {}) {
  const lockfile = (await readAsset(repoRoot, "pnpm-lock.yaml")).toString("utf8");
  // 运行根迁移后仍拒绝遗留 QA 路径，避免旧临时工程进入产品锁文件。
  if (/^ {2}["']?\.(?:codex|agent)-runtime\//m.test(lockfile))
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
  for (const kind of computerUseArchiveKinds) await resolveComputerUseArchive(kind, { repoRoot });
  const offlinePlugins = await resolveOfflinePluginArchives({ repoRoot });
  const hubSkills = await resolveBundledHubSkills({ repoRoot });
  await resolveBundledNpmArchive({ repoRoot });
  const remoteNodes = await resolveRemoteNodeDistributions({ repoRoot });
  return {
    pluginSeedFiles,
    runtimeSourceFiles: runtimeSourceFiles.length,
    staticRuntimeFiles: Object.keys(runtimeManifest.files).length,
    vendorFiles: vendorFiles.size,
    computerUseArchives: computerUseArchiveKinds.length,
    offlinePluginArchives: offlinePlugins.length,
    bundledHubSkillArchives: hubSkills.length,
    bundledNpmArchives: 1,
    remoteNodeDeclarations: remoteNodes.length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await verifySourceAssets();
  console.log(
    `固定资源检查通过：内置插件 ${result.pluginSeedFiles} 项，沙箱源码 ${result.runtimeSourceFiles} 项，离线库与许可证 ${result.vendorFiles} 项，Computer Use 归档 ${result.computerUseArchives} 份，Hub 离线插件输入 ${result.offlinePluginArchives} 份，Hub 随包技能 ${result.bundledHubSkillArchives} 份，随包 npm ${result.bundledNpmArchives} 份，远端Node声明 ${result.remoteNodeDeclarations} 项`,
  );
}
