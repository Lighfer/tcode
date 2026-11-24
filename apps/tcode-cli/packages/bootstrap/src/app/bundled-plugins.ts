import { chmod, mkdir, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  TCODE_OFFICIAL_PLUGIN_MARKETPLACE as OFFICIAL_PLUGIN_MARKETPLACE,
  type Logger,
  type PluginLoadOutcome,
} from "@tcode/contracts";
import { TCODE_CUA_OFFICIAL_PLUGIN_ID } from "@tcode/shared";
import { createPluginStartupBudget } from "../plugin-startup-budget/index.js";
import {
  collectOfficialPluginSourceFiles,
  createOfficialPluginCacheRetryBudget,
  getOfficialPluginCacheRetryAttempts,
  isTransientOfficialPluginCacheFsError,
  type OfficialPluginCacheRetryBudget,
  pathExists,
  readOfficialPluginFileFacts,
  removeOfficialPluginCacheDirectory,
  renameOfficialPluginCachePath,
} from "./official-plugin-cache-fs.js";
import { isSeedCurrent, isSeedUsable, SEED_MARKER_FILE } from "./official-plugin-cache-state.js";
import type { OfficialPluginDefinition } from "./official-plugin-definitions.js";
import {
  officialPluginHostPrefixArgs,
  writeOfficialPluginRuntimeManifest,
} from "./official-plugin-runtime.js";
import {
  hashBytes,
  includedTopLevelPaths,
  modeForSeedFile,
  officialPluginCacheRoot,
  type OfficialPluginSeedFile,
  type OfficialPluginSeedPluginSource,
  type OfficialPluginSeedSource,
  readSeedFileBytes,
  resolveSeedSource,
  writeOfficialMarketplace,
} from "./official-plugin-seed-source.js";
import {
  isOfficialPluginSeedLockTimeoutError,
  withOfficialPluginSeedLock,
} from "./official-plugin-seed-lock.js";

export { bundleBaseDirs, candidateBaseDirs } from "./bundle-runtime-paths.js";

const SEED_LOCK_TOTAL_BUDGET_MS = 15_000;
const SOURCE_REBUILD_LIMIT = 3;
// admission 只提供资源互斥；成功描述由注入的进程 owner 持有，不放进会话或全局缓存。
const pendingSeeds = new Map<string, Promise<unknown>>();

interface PreparationInput {
  logger?: Logger;
  storageRoot: string;
}

export interface OfficialPluginPreparation {
  readonly signal: AbortSignal;
  readonly startupDegraded: boolean;
  resolvePlugins(resolve: () => Promise<PluginLoadOutcome>): Promise<PluginLoadOutcome>;
  prepare(input: PreparationInput): Promise<OfficialPluginDefinition[]>;
  invalidate(): void;
  dispose(): Promise<void>;
}

export function createOfficialPluginPreparation(options?: {
  startupTimeoutMs: number;
  onDegraded?: () => void;
}): OfficialPluginPreparation {
  const completed = new Map<string, { signature: string; facts: string }>();
  const pending = new Set<Promise<OfficialPluginDefinition[]>>();
  const controller = new AbortController();
  let revision = 0;
  const startup = options
    ? createPluginStartupBudget({
        timeoutMs: options.startupTimeoutMs,
        onTimeout(reason) {
          revision += 1;
          completed.clear();
          controller.abort(reason);
          options.onDegraded?.();
        },
      })
    : undefined;
  return {
    signal: controller.signal,
    get startupDegraded() {
      return startup?.degraded ?? false;
    },
    async resolvePlugins(resolveFn) {
      return startup ? await startup.resolvePlugins(resolveFn) : await resolveFn();
    },
    prepare(input) {
      if (controller.signal.aborted) return Promise.reject(controller.signal.reason);
      const run = withSeedAdmission(input.storageRoot, async (key) => {
        let lockDeadlineAt: number | undefined;
        let lastSourceError: unknown;
        for (let attempt = 0; attempt < SOURCE_REBUILD_LIMIT; attempt += 1) {
          controller.signal.throwIfAborted();
          try {
            const startedRevision = revision;
            const source = await resolveSeedSource(controller.signal);
            controller.signal.throwIfAborted();
            if (!source) {
              completed.delete(key);
              return [];
            }
            const signature = preparationSignature(input.storageRoot, source);
            const paths = preparationPaths(input.storageRoot, source);
            const previous = completed.get(key);
            const facts = previous ? await readOfficialPluginFileFacts(paths) : undefined;
            const reusable =
              previous?.signature === signature && facts !== undefined && previous.facts === facts;
            completed.delete(key);
            lockDeadlineAt ??= Date.now() + SEED_LOCK_TOTAL_BUDGET_MS;
            const failedSeeds = reusable
              ? []
              : await prepareBundledOfficialPlugins(
                  input,
                  source,
                  controller.signal,
                  lockDeadlineAt,
                );
            controller.signal.throwIfAborted();
            // 命中时保留首次校验基准，避免把期间的外部改写误记为已准备成功。
            const preparedFacts = reusable ? facts : await readOfficialPluginFileFacts(paths);
            const current = await resolveSeedSource(controller.signal);
            controller.signal.throwIfAborted();
            // 必须在 admission 内复核；失效和持续外部改写不能让旧结果离开边界。
            if (
              startedRevision !== revision ||
              !current ||
              signature !== preparationSignature(input.storageRoot, current) ||
              preparedFacts !== (await readOfficialPluginFileFacts(paths))
            ) {
              continue;
            }
            if (failedSeeds.length === 0 && preparedFacts !== undefined) {
              completed.set(key, { signature, facts: preparedFacts });
            }
            return failedSeeds;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "TCODE_PLUGIN_SOURCES_CHANGED") {
              throw error;
            }
            lastSourceError = error;
            continue;
          }
        }
        throw Object.assign(new Error("Plugin seed sources changed", { cause: lastSourceError }), {
          code: "TCODE_PLUGIN_SOURCES_CHANGED",
        });
      });
      pending.add(run);
      void run.then(
        () => pending.delete(run),
        () => pending.delete(run),
      );
      return run;
    },
    invalidate() {
      revision += 1;
      completed.clear();
    },
    async dispose() {
      controller.abort();
      startup?.dispose(controller.signal.reason);
      completed.clear();
      await Promise.allSettled(pending);
    },
  };
}

async function withSeedAdmission<T>(
  storageRoot: string,
  operation: (key: string) => Promise<T>,
): Promise<T> {
  await mkdir(storageRoot, { recursive: true });
  const key = await realpath(storageRoot);
  const previous = pendingSeeds.get(key) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(() => operation(key));
  pendingSeeds.set(key, run);
  try {
    return await run;
  } finally {
    if (pendingSeeds.get(key) === run) pendingSeeds.delete(key);
  }
}

function preparationSignature(storageRoot: string, source: OfficialPluginSeedSource): string {
  return JSON.stringify([
    resolve(storageRoot),
    process.execPath,
    officialPluginHostPrefixArgs(),
    source.kind,
    source.plugins.map((plugin) => [
      plugin.definition.name,
      plugin.definition.version,
      plugin.rootPath,
      plugin.hash,
      plugin.buildIdentity,
      plugin.missingSeedPaths,
    ]),
  ]);
}

function preparationPaths(storageRoot: string, source: OfficialPluginSeedSource): string[] {
  return ["bundled-marketplace.json", "marketplace.json"]
    .map((name) => join(storageRoot, "marketplaces", OFFICIAL_PLUGIN_MARKETPLACE, name))
    .concat(
      source.plugins.flatMap((plugin) =>
        [
          SEED_MARKER_FILE,
          ".tcode-plugin/plugin.json",
          ...(plugin.definition.requiredSeedPaths ?? []),
        ].map((path) =>
          join(officialPluginCacheRoot(storageRoot, plugin.definition), ...path.split("/")),
        ),
      ),
    );
}

async function prepareBundledOfficialPlugins(
  input: PreparationInput,
  source: OfficialPluginSeedSource,
  signal?: AbortSignal,
  seedLockDeadlineAt = Date.now() + SEED_LOCK_TOTAL_BUDGET_MS,
): Promise<OfficialPluginDefinition[]> {
  signal?.throwIfAborted();
  await writeOfficialMarketplace(input.storageRoot, source);
  const retryBudget = createOfficialPluginCacheRetryBudget({ signal });
  const failedSeeds: OfficialPluginDefinition[] = [];
  for (const plugin of source.plugins) {
    signal?.throwIfAborted();
    const pluginId = `${plugin.definition.name}@${OFFICIAL_PLUGIN_MARKETPLACE}`;
    const targetRoot = officialPluginCacheRoot(input.storageRoot, plugin.definition);
    if (plugin.missingSeedPaths.length > 0) {
      warnCacheDegraded(input.logger, {
        error: Object.assign(
          new Error(
            `Bundled official plugin ${plugin.definition.name} is missing required seed assets: ${plugin.missingSeedPaths.join(", ")}`,
          ),
          { code: "TCODE_PLUGIN_SEED_INCOMPLETE" },
        ),
        missingSeedPaths: plugin.missingSeedPaths,
        operation: "seed_plugin",
        pluginId,
        targetRoot,
      });
      failedSeeds.push(plugin.definition);
      continue;
    }
    try {
      await seedSinglePlugin({
        input,
        source,
        plugin,
        targetRoot,
        retryBudget,
        signal,
        seedLockDeadlineAt,
      });
    } catch (error) {
      if (
        isTransientOfficialPluginCacheFsError(error) ||
        isOfficialPluginSeedLockTimeoutError(error) ||
        isCrossDeviceFsError(error) ||
        (isNotFoundFsError(error) && (await isSeedCurrent(targetRoot, plugin)))
      ) {
        warnCacheDegraded(input.logger, {
          error,
          operation: "seed_plugin",
          pluginId,
          targetRoot,
        });
        failedSeeds.push(plugin.definition);
        continue;
      }
      throw error;
    }
  }
  return failedSeeds;
}

async function seedSinglePlugin(params: {
  input: PreparationInput;
  source: OfficialPluginSeedSource;
  plugin: OfficialPluginSeedPluginSource;
  targetRoot: string;
  retryBudget: OfficialPluginCacheRetryBudget;
  signal?: AbortSignal;
  seedLockDeadlineAt: number;
}): Promise<void> {
  const { source, plugin, targetRoot, retryBudget, signal, seedLockDeadlineAt } = params;
  await withOfficialPluginSeedLock(
    targetRoot,
    async () => {
      signal?.throwIfAborted();
      const manifestFile = plugin.files.find((file) => file.path === ".tcode-plugin/plugin.json");
      if (!manifestFile)
        throw new Error(`Bundled plugin manifest is missing: ${plugin.definition.name}`);
      const sourceManifestContents = (
        await readSeedFileBytes(source, plugin, manifestFile)
      ).toString("utf8");
      if (await isSeedCurrent(targetRoot, plugin)) {
        await cleanupLegacySeedBackup(targetRoot, retryBudget);
        const manifestWritten = await tryWriteOfficialPluginRuntimeManifest({
          sourceManifestContents,
          relativeServerPath: plugin.definition.mcpServerRelativePath,
          pluginName: plugin.definition.name,
          retryBudget,
          rootPath: targetRoot,
        });
        if (manifestWritten) return;
      }

      const temporaryRoot = `${targetRoot}.tmp-${process.pid}-${Date.now()}`;
      await removeOfficialPluginCacheDirectory(temporaryRoot, retryBudget);
      await mkdir(temporaryRoot, { recursive: true });

      try {
        const files: OfficialPluginSeedFile[] =
          source.kind === "filesystem" && plugin.rootPath
            ? await collectOfficialPluginSourceFiles(
                plugin.rootPath,
                new Set([
                  ...includedTopLevelPaths,
                  ...(plugin.definition.runtimeTopLevelPaths ?? []),
                ]),
                signal,
              )
            : plugin.files;
        for (const file of files) {
          signal?.throwIfAborted();
          const bytes = await readSeedFileBytes(source, plugin, file, signal);
          signal?.throwIfAborted();
          if (source.kind === "sea" && hashBytes(bytes) !== file.sha256) {
            throw Object.assign(
              new Error(
                `Bundled plugin asset hash mismatch: ${plugin.definition.name}/${file.path}`,
              ),
              { code: "TCODE_PLUGIN_SOURCES_CHANGED" },
            );
          }
          const outputPath = join(temporaryRoot, ...file.path.split("/"));
          await mkdir(dirname(outputPath), { recursive: true });
          signal?.throwIfAborted();
          await writeFile(outputPath, bytes, { signal });
          signal?.throwIfAborted();
          await chmod(outputPath, modeForSeedFile(file.path, file.mode));
        }

        signal?.throwIfAborted();
        // 延后枚举后，源入口可能在检查与复制之间消失；不能给残缺目录写成功 marker。
        if (!(await isSeedUsable(temporaryRoot, plugin.definition))) {
          throw Object.assign(new Error("Plugin seed source became incomplete"), {
            code: "TCODE_PLUGIN_SOURCES_CHANGED",
          });
        }
        await writeFile(
          join(temporaryRoot, SEED_MARKER_FILE),
          JSON.stringify(seedMarker(source, plugin), null, 2),
        );
        signal?.throwIfAborted();
        await replaceSeedRoot(temporaryRoot, targetRoot, plugin, retryBudget);
        signal?.throwIfAborted();
        await writeOfficialPluginRuntimeManifest({
          sourceManifestContents,
          relativeServerPath: plugin.definition.mcpServerRelativePath,
          pluginName: plugin.definition.name,
          retryBudget,
          rootPath: targetRoot,
        });
      } catch (error) {
        try {
          const cleanupBudget = { ...retryBudget, signal: undefined, sleep: delay };
          await removeOfficialPluginCacheDirectory(temporaryRoot, cleanupBudget);
        } catch {
          // 临时目录清理失败不能覆盖真正的 seed 错误；目录名唯一，不会污染后续加载。
        }
        throw error;
      }
    },
    { signal, timeoutMs: Math.max(0, seedLockDeadlineAt - Date.now()) },
  );
}

async function tryWriteOfficialPluginRuntimeManifest(input: {
  sourceManifestContents?: string;
  relativeServerPath?: readonly string[];
  pluginName: string;
  retryBudget: OfficialPluginCacheRetryBudget;
  rootPath: string;
}): Promise<boolean> {
  try {
    await writeOfficialPluginRuntimeManifest(input);
    return true;
  } catch (error) {
    if (isTransientOfficialPluginCacheFsError(error)) throw error;
    return false;
  }
}

export async function resolveOfficialPluginRoots(input: {
  /** 旧调用方兼容参数；seed 与配置无关，抑制规则由 discovery 每次投影。 */
  env?: NodeJS.ProcessEnv;
  extraRoots?: string[];
  logger?: Logger;
  storageRoot: string;
  suppressedBuiltins?: ReadonlySet<string>;
  preparation?: OfficialPluginPreparation;
}): Promise<string[]> {
  const failedSeeds = await (input.preparation ?? createOfficialPluginPreparation()).prepare({
    logger: input.logger,
    storageRoot: input.storageRoot,
  });
  input.preparation?.signal.throwIfAborted();

  const fallbackRoots: string[] = [];
  for (const definition of failedSeeds) {
    // Android 0.1.0 可从工作区执行假工具；安全更新失败时不能重新激活旧缓存。
    if (definition.name === "android-emulator") continue;
    // CUA 的 frame contract 随 wrapper 与 producer 原子升级。
    if (`${definition.name}@${OFFICIAL_PLUGIN_MARKETPLACE}` === TCODE_CUA_OFFICIAL_PLUGIN_ID) {
      continue;
    }
    const fallbackRoot = await findUsableOfficialPluginFallback(input.storageRoot, definition);
    if (fallbackRoot) fallbackRoots.push(fallbackRoot);
  }
  return [...new Set([...(input.extraRoots ?? []), ...fallbackRoots])];
}

async function findUsableOfficialPluginFallback(
  storageRoot: string,
  definition: OfficialPluginDefinition,
): Promise<string | undefined> {
  const targetRoot = officialPluginCacheRoot(storageRoot, definition);
  if (await isSeedUsable(targetRoot, definition)) return undefined;

  let entries;
  try {
    entries = await readdir(dirname(targetRoot), { withFileTypes: true });
  } catch (error) {
    if (isNotFoundFsError(error)) return undefined;
    throw error;
  }

  const candidates = entries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name !== definition.version &&
        !entry.name.includes(".backup") &&
        !entry.name.includes(".seed-lock") &&
        !entry.name.includes(".tmp-"),
    )
    .sort((left, right) =>
      right.name.localeCompare(left.name, undefined, { numeric: true, sensitivity: "base" }),
    )
    .map((entry) => join(dirname(targetRoot), entry.name));
  for (const rootPath of candidates) {
    if (await isSeedUsable(rootPath, definition)) return rootPath;
  }
  return undefined;
}

async function replaceSeedRoot(
  temporaryRoot: string,
  targetRoot: string,
  plugin: OfficialPluginSeedPluginSource,
  retryBudget: OfficialPluginCacheRetryBudget,
): Promise<void> {
  retryBudget.signal?.throwIfAborted();
  // 已移走旧目录后必须完成替换或回滚；超时调用方已降级，不能中止半个事务。
  retryBudget = { ...retryBudget, signal: undefined, sleep: delay };
  const backupRoot = `${targetRoot}.backup-${process.pid}-${Date.now()}`;
  let movedTargetToBackup = false;
  await mkdir(dirname(targetRoot), { recursive: true });
  if (await pathExists(targetRoot)) {
    try {
      await renameOfficialPluginCachePath(targetRoot, backupRoot, retryBudget);
      movedTargetToBackup = true;
    } catch (error) {
      if (isCrossDeviceFsError(error)) {
        await removeOfficialPluginCacheDirectory(join(targetRoot, SEED_MARKER_FILE), retryBudget);
        await removeOfficialPluginCacheDirectory(targetRoot, retryBudget);
      } else if (!isNotFoundFsError(error)) {
        throw error;
      }
    }
  }

  try {
    await renameOfficialPluginCachePath(temporaryRoot, targetRoot, retryBudget);
  } catch (error) {
    if (await isSeedCurrent(targetRoot, plugin)) {
      await removeOfficialPluginCacheDirectory(temporaryRoot, retryBudget);
      if (movedTargetToBackup) {
        await removeOfficialPluginCacheDirectory(backupRoot, retryBudget);
      }
      await cleanupLegacySeedBackup(targetRoot, retryBudget);
      return;
    }
    if (movedTargetToBackup && !(await pathExists(targetRoot)) && (await pathExists(backupRoot))) {
      await renameOfficialPluginCachePath(backupRoot, targetRoot, retryBudget);
    }
    throw error;
  }

  if (movedTargetToBackup) {
    await removeOfficialPluginCacheDirectory(backupRoot, retryBudget);
  }
  await cleanupLegacySeedBackup(targetRoot, retryBudget);
}

async function cleanupLegacySeedBackup(
  targetRoot: string,
  retryBudget: OfficialPluginCacheRetryBudget,
): Promise<void> {
  const backupRoot = `${targetRoot}.backup`;
  if (!(await pathExists(backupRoot))) return;
  await removeOfficialPluginCacheDirectory(backupRoot, retryBudget);
}

function isNotFoundFsError(error: unknown): error is NodeJS.ErrnoException {
  return (
    typeof error === "object" &&
    error !== null &&
    String((error as NodeJS.ErrnoException).code) === "ENOENT"
  );
}

function isCrossDeviceFsError(error: unknown): error is NodeJS.ErrnoException {
  return (
    typeof error === "object" && error !== null && (error as NodeJS.ErrnoException).code === "EXDEV"
  );
}

function warnCacheDegraded(
  logger: Logger | undefined,
  input: {
    error: NodeJS.ErrnoException;
    missingSeedPaths?: readonly string[];
    operation: "remove_suppressed_plugin" | "seed_plugin";
    pluginId: string;
    targetRoot: string;
  },
): void {
  logger?.warn("Official plugin cache operation degraded", {
    attempts: getOfficialPluginCacheRetryAttempts(input.error),
    degraded: true,
    errorCode: input.error.code,
    ...(input.missingSeedPaths ? { missingSeedPaths: input.missingSeedPaths } : {}),
    module: "bootstrap.official_plugin_cache",
    operation: input.operation,
    pluginId: input.pluginId,
    targetRoot: input.targetRoot,
  });
}

function seedMarker(source: OfficialPluginSeedSource, plugin: OfficialPluginSeedPluginSource) {
  return {
    hash: plugin.hash,
    ...(plugin.buildIdentity === undefined ? {} : { buildIdentity: plugin.buildIdentity }),
    marketplace: OFFICIAL_PLUGIN_MARKETPLACE,
    plugin: plugin.definition.name,
    pluginVersion: plugin.definition.version,
    source: source.kind,
    version: 1,
  };
}
