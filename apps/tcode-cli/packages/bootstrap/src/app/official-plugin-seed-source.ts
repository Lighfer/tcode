import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { writeBundledOfficialMarketplacePartition } from "@tcode/adapters";
import { TCODE_OFFICIAL_PLUGIN_MARKETPLACE as OFFICIAL_PLUGIN_MARKETPLACE } from "@tcode/contracts";
import { candidateBaseDirs } from "./bundle-runtime-paths.js";
import { pathExists, readOfficialPluginBuildIdentity } from "./official-plugin-cache-fs.js";
import {
  OFFICIAL_PLUGIN_DEFINITIONS,
  type OfficialPluginDefinition,
} from "./official-plugin-definitions.js";

const SEA_PLUGIN_ASSET_PREFIX = "tcode-official-plugins/";
const SEA_PLUGIN_MANIFEST_ASSET_KEY = `${SEA_PLUGIN_ASSET_PREFIX}manifest.json`;

export const includedTopLevelPaths = new Set([
  ".mcp.json",
  ".tcode-plugin",
  "README.md",
  // 官方内容插件新增 agents 后，filesystem seed 的顶层白名单未同步，目录被静默裁掉。
  "agents",
  "commands",
  "dist",
  "docs",
  "hooks",
  "output-styles",
  "package.json",
  "scripts",
  "skills",
  "templates",
]);

export interface OfficialPluginSeedFile {
  mode?: number;
  path: string;
  sha256?: string;
  sourcePath?: string;
}

export interface OfficialPluginSeedPluginSource {
  definition: OfficialPluginDefinition;
  /** SEA 持有完整清单；filesystem 先登记 manifest，只有复制时才枚举。 */
  files: OfficialPluginSeedFile[];
  hash?: string;
  /** definition 声明 buildIdentityPath 时读取的构建身份；同版本下它变化也要重建。 */
  buildIdentity?: string;
  missingSeedPaths: string[];
  rootPath?: string;
}

export interface OfficialPluginSeedSource {
  kind: "filesystem" | "sea";
  plugins: OfficialPluginSeedPluginSource[];
}

interface SeaOfficialPluginManifest {
  hash: string;
  plugins: Array<{
    files: OfficialPluginSeedFile[];
    marketplace: string;
    name: string;
    version: string;
  }>;
  version: 1;
}

type SeaModule = typeof import("node:sea");

export async function resolveSeedSource(
  signal: AbortSignal,
): Promise<OfficialPluginSeedSource | undefined> {
  const seaSource = resolveSeaSeedSource();
  if (seaSource) return seaSource;
  try {
    return await resolveFilesystemSeedSource(signal);
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? ""))
      throw Object.assign(new Error("Plugin seed source disappeared", { cause: error }), {
        code: "TCODE_PLUGIN_SOURCES_CHANGED",
      });
    throw error;
  }
}

function resolveSeaSeedSource(): OfficialPluginSeedSource | undefined {
  const sea = getSeaModule();
  if (!sea?.isSea()) return undefined;

  const manifest = readSeaManifest(sea);
  if (!manifest) return undefined;
  const plugins = OFFICIAL_PLUGIN_DEFINITIONS.flatMap((definition) => {
    const plugin = manifest.plugins.find(
      (item) =>
        item.marketplace === OFFICIAL_PLUGIN_MARKETPLACE &&
        item.name === definition.name &&
        item.version === definition.version,
    );
    if (!plugin) return [];
    const buildIdentityFile = definition.buildIdentityPath
      ? plugin.files.find((file) => file.path === definition.buildIdentityPath)
      : undefined;
    return [
      {
        definition,
        files: plugin.files,
        hash: hashSeedFiles(plugin.files),
        ...(buildIdentityFile ? { buildIdentity: buildIdentityFile.sha256 } : {}),
        missingSeedPaths: findMissingOfficialPluginSeedPaths(definition, plugin.files),
      },
    ];
  });
  if (plugins.length === 0) return undefined;

  return {
    kind: "sea",
    plugins,
  };
}

async function resolveFilesystemSeedSource(
  signal: AbortSignal,
): Promise<OfficialPluginSeedSource | undefined> {
  const plugins: OfficialPluginSeedPluginSource[] = [];
  for (const definition of OFFICIAL_PLUGIN_DEFINITIONS) {
    signal.throwIfAborted();
    const rootPath = await resolveFilesystemPluginRoot(definition, signal);
    if (!rootPath) continue;
    // Desktop 每次重开都全量读源文件算 SHA 会放大慢 IO；资源更新改由发布版本负责。
    const missingSeedPaths: string[] = [];
    for (const path of definition.requiredSeedPaths ?? []) {
      signal.throwIfAborted();
      if (!(await pathExists(join(rootPath, ...path.split("/"))))) missingSeedPaths.push(path);
    }
    plugins.push({
      definition,
      files: [
        {
          path: ".tcode-plugin/plugin.json",
          sourcePath: join(rootPath, ".tcode-plugin", "plugin.json"),
        },
      ],
      buildIdentity: await readOfficialPluginBuildIdentity(rootPath, definition, signal),
      missingSeedPaths,
      rootPath,
    });
  }
  if (plugins.length === 0) return undefined;
  return {
    kind: "filesystem",
    plugins,
  };
}

function findMissingOfficialPluginSeedPaths(
  definition: Pick<OfficialPluginDefinition, "requiredSeedPaths">,
  files: ReadonlyArray<{ path: string }>,
): string[] {
  const availablePaths = new Set(files.map((file) => file.path));
  return (definition.requiredSeedPaths ?? []).filter(
    (requiredPath) => !availablePaths.has(requiredPath),
  );
}

function getSeaModule(): SeaModule | undefined {
  const getBuiltinModule = process.getBuiltinModule as ((id: "node:sea") => SeaModule) | undefined;
  try {
    return getBuiltinModule?.("node:sea");
  } catch {
    return undefined;
  }
}

function readSeaManifest(sea: SeaModule): SeaOfficialPluginManifest | undefined {
  try {
    const raw = sea.getAsset(SEA_PLUGIN_MANIFEST_ASSET_KEY, "utf8");
    const manifest = JSON.parse(raw) as SeaOfficialPluginManifest;
    return manifest.version === 1 && Array.isArray(manifest.plugins) ? manifest : undefined;
  } catch {
    return undefined;
  }
}

async function resolveFilesystemPluginRoot(
  definition: OfficialPluginDefinition,
  signal: AbortSignal,
): Promise<string | undefined> {
  for (const baseDir of candidateBaseDirs()) {
    for (const relativePath of definition.rootCandidates) {
      signal.throwIfAborted();
      const rootPath = resolve(baseDir, relativePath);
      if (await pathExists(join(rootPath, ".tcode-plugin", "plugin.json"))) return rootPath;
    }
  }
  return undefined;
}

export async function readSeedFileBytes(
  source: OfficialPluginSeedSource,
  plugin: OfficialPluginSeedPluginSource,
  file: OfficialPluginSeedFile,
  signal?: AbortSignal,
): Promise<Buffer> {
  if (source.kind === "filesystem" && file.sourcePath)
    return await readFile(file.sourcePath, { signal });
  const sea = getSeaModule();
  if (!sea?.isSea()) throw new Error("SEA plugin asset is unavailable outside SEA runtime.");
  return Buffer.from(
    sea.getRawAsset(
      `${SEA_PLUGIN_ASSET_PREFIX}${OFFICIAL_PLUGIN_MARKETPLACE}/${plugin.definition.name}/${plugin.definition.version}/${file.path}`,
    ),
  );
}

export async function writeOfficialMarketplace(
  storageRoot: string,
  source: OfficialPluginSeedSource,
): Promise<void> {
  await writeBundledOfficialMarketplacePartition({
    manifest: {
      name: OFFICIAL_PLUGIN_MARKETPLACE,
      plugins: await Promise.all(
        source.plugins.map(async (plugin) => {
          const description = await readSeedPluginDescription(source, plugin);
          return {
            cachePath: officialPluginCacheRoot(storageRoot, plugin.definition),
            // 未安装/已卸载时商店读目录条目的 componentTypes 判断「UI 插件」；缺失会掉进分类分组。
            ...(plugin.definition.componentTypes
              ? { componentTypes: [...plugin.definition.componentTypes] }
              : {}),
            ...(description ? { description } : {}),
            name: plugin.definition.name,
            source: source.kind,
            version: plugin.definition.version,
            ...plugin.definition.listing,
          };
        }),
      ),
      version: 1,
    },
    storageRoot,
  });
}

async function readSeedPluginDescription(
  source: OfficialPluginSeedSource,
  plugin: OfficialPluginSeedPluginSource,
): Promise<string | undefined> {
  const manifestFile = plugin.files.find((file) => file.path === ".tcode-plugin/plugin.json");
  if (!manifestFile) return undefined;
  try {
    const parsed = JSON.parse(
      (await readSeedFileBytes(source, plugin, manifestFile)).toString("utf8"),
    ) as {
      description?: unknown;
    };
    return typeof parsed.description === "string" && parsed.description.trim().length > 0
      ? parsed.description
      : undefined;
  } catch {
    return undefined;
  }
}

export function officialPluginCacheRoot(
  storageRoot: string,
  definition: OfficialPluginDefinition,
): string {
  return join(
    storageRoot,
    "cache",
    OFFICIAL_PLUGIN_MARKETPLACE,
    definition.name,
    definition.version,
  );
}

export function modeForSeedFile(filePath: string, sourceMode?: number): number {
  if (sourceMode !== undefined && (sourceMode & 0o111) !== 0) return 0o755;

  const normalizedPath = filePath.split(sep).join("/");
  if (/(?:^|\/)dist\/mcp\/server\.js$/i.test(normalizedPath)) return 0o755;
  if (normalizedPath.startsWith("hooks/") && !/\.(json|md|txt)$/iu.test(normalizedPath)) {
    return 0o755;
  }

  return 0o644;
}

function hashSeedFiles(files: OfficialPluginSeedFile[]): string {
  return hashBytes(
    JSON.stringify(
      files.map((file) => [file.path, file.sha256, modeForSeedFile(file.path, file.mode)]),
    ),
  );
}

export function hashBytes(bytes: string | Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}
