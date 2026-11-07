import type { Dirent } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isOfficialMarketplaceId, type Logger } from "@tcode/contracts";
import { sanitizePluginId } from "./helpers.js";

/**
 * 插件版本缓存与市场来源暂存目录的回收规则，见 plugin-cache-retention.spec.md。
 *
 * 本模块只负责路径计算与删除，不读取登记状态；调用方（marketplace.ts）在持有插件存储锁时传入
 * 已确认的保留项。回收对象都是 TCode 自己的 `cache/` 与 `marketplaces/` 目录，且路径由市场名、
 * 插件名经 `sanitizePluginId` 计算后再校验层级，不使用登记中的路径作为整目录回收的根。
 */

/** 单个插件的缓存根目录：`cache/<市场>/<插件>`，其下每个不以 `.` 开头的子目录是一个版本。 */
function getPluginCacheRoot(storageRoot: string, marketplace: string, name: string): string {
  return join(storageRoot, "cache", sanitizePluginId(marketplace), sanitizePluginId(name));
}

/** 单个版本的缓存目录，登记里的 `installPath` 默认指向这里。 */
export function getPluginCacheDir(
  storageRoot: string,
  marketplace: string,
  name: string,
  version: string,
): string {
  return join(getPluginCacheRoot(storageRoot, marketplace, name), sanitizePluginId(version));
}

/** 记录升级前每个插件登记的 `installPath`，升级后据此保留上一版本。 */
export function snapshotInstallPaths(
  plugins: readonly { id: string; installPath: string }[],
): Map<string, string> {
  return new Map(plugins.map((record) => [record.id, record.installPath]));
}

/**
 * 卸载后删除整个插件缓存目录（含旧版本与残留的恢复现场）。官方市场的缓存是随包种子和详情页读取
 * 组件的只读资产，不删除。删除失败只记录告警，不影响卸载结果。
 */
export async function removePluginCacheRoot(
  storageRoot: string,
  plugin: { marketplace: string; name: string },
  logger?: Logger,
): Promise<void> {
  if (isOfficialMarketplaceId(plugin.marketplace)) return;
  const cacheRoot = resolveBoundedChild(
    join(storageRoot, "cache"),
    getPluginCacheRoot(storageRoot, plugin.marketplace, plugin.name),
    2,
  );
  if (!cacheRoot) {
    logger?.warn("plugin cache root is outside cache directory, cleanup skipped", {
      marketplace: plugin.marketplace,
      name: plugin.name,
    });
    return;
  }
  await removeBestEffort(cacheRoot, logger);
}

/**
 * 升级后回收旧版本：每个插件的缓存根下只保留当前版本与升级前登记的上一版本，
 * 上一版本留给升级前已打开的会话继续读取其中的文件。以 `.` 开头的条目是目录原子切换的恢复现场，不回收。
 * 当前版本不在缓存根内时无法确认保留项，一个目录都不删。
 */
export async function pruneReplacedPluginVersions(
  storageRoot: string,
  installed: readonly { id: string; installPath: string; marketplace: string; name: string }[],
  previousInstallPaths: ReadonlyMap<string, string>,
  logger?: Logger,
): Promise<void> {
  for (const record of installed) {
    if (isOfficialMarketplaceId(record.marketplace)) continue;
    const cacheRoot = resolveBoundedChild(
      join(storageRoot, "cache"),
      getPluginCacheRoot(storageRoot, record.marketplace, record.name),
      2,
    );
    if (!cacheRoot || !resolveBoundedChild(cacheRoot, record.installPath, 1)) {
      logger?.warn("plugin version prune skipped, install path is outside plugin cache root", {
        pluginId: record.id,
        installPath: record.installPath,
      });
      continue;
    }
    const keep = new Set(
      [record.installPath, previousInstallPaths.get(record.id)]
        .filter((path): path is string => path !== undefined)
        .map(normalizeForCompare),
    );
    let entries: Dirent[];
    try {
      entries = await readdir(cacheRoot, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      logger?.warn("plugin version directory scan failed", {
        cacheRoot,
        error: describeError(error),
      });
      continue;
    }
    for (const entry of entries) {
      // 链接和文件不是版本目录；点前缀条目归原子切换所有。
      if (entry.name.startsWith(".") || !entry.isDirectory()) continue;
      const path = join(cacheRoot, entry.name);
      if (keep.has(normalizeForCompare(path))) continue;
      await removeBestEffort(path, logger);
    }
  }
}

/**
 * 市场来源移除后，如果该市场不再是已知市场、也没有已安装插件属于它，回收 `marketplaces/<市场>` 暂存目录。
 * 已安装插件运行时只读自己的 cache 副本，但仍属于该市场的孤立插件要保留暂存目录，待最后一个插件卸载后再回收。
 * 官方市场的暂存目录由官方市场重建逻辑维护，不在这里回收。
 */
export async function removeUnusedMarketplaceStaging(
  storageRoot: string,
  marketplace: string,
  knownMarketplaces: readonly { id: string }[],
  installedPlugins: readonly { marketplace: string }[],
  logger?: Logger,
): Promise<void> {
  if (isOfficialMarketplaceId(marketplace)) return;
  if (knownMarketplaces.some((record) => record.id === marketplace)) return;
  if (installedPlugins.some((record) => record.marketplace === marketplace)) return;
  const staging = resolveBoundedChild(
    join(storageRoot, "marketplaces"),
    join(storageRoot, "marketplaces", sanitizePluginId(marketplace)),
    1,
  );
  if (!staging) {
    logger?.warn(
      "marketplace staging directory is outside marketplaces directory, cleanup skipped",
      {
        marketplace,
      },
    );
    return;
  }
  await removeBestEffort(staging, logger);
}

/**
 * 返回 `candidate` 相对 `root` 恰好 `depth` 层且不含 `.`、`..` 段时的路径，否则返回 null。
 * 用来拦住名称被净化后仍含 `..` 等导致回收根跑出 TCode 缓存目录的情况。
 */
function resolveBoundedChild(root: string, candidate: string, depth: number): string | null {
  const rel = relative(root, candidate);
  if (rel === "" || isAbsolute(rel)) return null;
  const segments = rel.split(sep);
  const bounded =
    segments.length === depth &&
    segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
  return bounded ? candidate : null;
}

/** Windows 文件系统不区分大小写，保留项按小写比较；Linux 上只会多保留，不会误删。 */
function normalizeForCompare(path: string): string {
  return resolve(path).toLowerCase();
}

async function removeBestEffort(path: string, logger: Logger | undefined): Promise<void> {
  try {
    await rm(path, { force: true, recursive: true });
    logger?.info("plugin cache directory removed", { path });
  } catch (error) {
    // 旧版本进程仍占用文件等情况不应让升级或卸载失败，留待下一次操作重试。
    logger?.warn("plugin cache directory removal failed", { path, error: describeError(error) });
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
