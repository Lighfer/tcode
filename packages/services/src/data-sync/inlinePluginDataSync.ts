import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  pickPortablePluginOptions,
  type DataSyncImportItem,
  type DataSyncImportResultItem,
  type DataSyncListItem,
  type PluginDataSyncPayload,
} from "@tcode/shared";

import {
  createPluginSyncArchive,
  extractPluginSyncArchive,
} from "#src/plugin-sync/pluginSyncArchive.js";
import { resolvePluginSyncPathWithin } from "#src/plugin-sync/pluginSyncPath.js";
import {
  createShortHash,
  getUserZcodeConfigPath,
  getUserZcodePluginRoot,
  readPluginManifestInfo,
  resolveUserHomeDir,
  toSafeDirectoryName,
} from "#src/plugin-sync/pluginSyncService.js";
import { checkRemoteSyncDirectoriesWriteAccess } from "#src/remote-sync/remoteSyncWriteAccess.js";
import type { IDataSyncCategoryService } from "./contract.js";
import { hashDirectoryContent, isPathWithin, scanDirectoryContent } from "./directoryContent.js";
import { errorMessage } from "./syncUtils.js";
import {
  publishDirectoryOwned,
  type OwnedDirectoryImportReceipt,
} from "#src/fs/ownedDirectoryImport.js";

import {
  logger,
  PLUGIN_DATA_DIRECTORY,
  CONTENT_OPTIONS,
  type ResolvedInlinePlugin,
  inlinePluginKey,
  resolveInlinePlugins,
  type CreatedPlugin,
  registerCreatedPlugins,
} from "./inlinePluginDataSyncState.js";
export function createInlinePluginDataSyncMethods(options: {
  maxItemBytes: number;
}): IDataSyncCategoryService<PluginDataSyncPayload> {
  const { maxItemBytes } = options;

  async function listItem(plugin: ResolvedInlinePlugin): Promise<DataSyncListItem> {
    const scan = await scanDirectoryContent(plugin.contentRoot, CONTENT_OPTIONS);
    return {
      key: plugin.key,
      name: plugin.manifest.name,
      pluginId: plugin.manifest.pluginId,
      ...(plugin.manifest.description ? { description: plugin.manifest.description } : {}),
      ...(plugin.manifest.version ? { version: plugin.manifest.version } : {}),
      signature: { fileCount: scan.fileCount, totalBytes: scan.totalBytes },
      enabled: plugin.enabled,
      ...(scan.totalBytes > maxItemBytes
        ? { exportBlockedReason: "size-limit" as const }
        : scan.containsSymlink
          ? { exportBlockedReason: "contains-symlink" as const }
          : {}),
      ...(plugin.overwriteBlockedReason
        ? { overwriteBlockedReason: plugin.overwriteBlockedReason }
        : {}),
    };
  }

  /** 超限项不计算哈希（性能措施 3）。 */
  async function hashPlugin(plugin: ResolvedInlinePlugin): Promise<string | undefined> {
    const scan = await scanDirectoryContent(plugin.contentRoot, CONTENT_OPTIONS);
    return scan.totalBytes > maxItemBytes
      ? undefined
      : await hashDirectoryContent(plugin.contentRoot, CONTENT_OPTIONS);
  }

  /**
   * 新建位置：`~/.tcode/plugins/<来源目录名>`；被占用时加短哈希后缀（目录名不参与对齐）。
   * 根目录通过mkdir排他发布；rename在POSIX可替换已有空目录，不能用存在性检查证明占用保护。
   * 首选位置被占用时使用后缀，目标与已有链接均不合并或覆盖。
   */
  async function publishToCreateTarget(
    extractedPath: string,
    targetRoot: string,
    directoryName: string,
  ): Promise<{ path: string; ownership: OwnedDirectoryImportReceipt }> {
    const preferred = resolvePluginSyncPathWithin(targetRoot, directoryName);
    await mkdir(dirname(preferred), { recursive: true });
    try {
      return { path: preferred, ownership: await publishDirectoryOwned(extractedPath, preferred) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const fallback = resolvePluginSyncPathWithin(
      targetRoot,
      toSafeDirectoryName(`${directoryName}-${createShortHash(randomUUID()).slice(0, 8)}`),
    );
    return { path: fallback, ownership: await publishDirectoryOwned(extractedPath, fallback) };
  }

  async function importOne(params: {
    item: DataSyncImportItem;
    index: number;
    payloadItem: PluginDataSyncPayload["items"][number] | undefined;
    incomingRoot: string;
    tempRoot: string;
    targetRoot: string;
    current: Map<string, ResolvedInlinePlugin>;
    /** 还原失败时调用：临时目录里留着原内容，不能删除。 */
    keepTempRoot: () => void;
  }): Promise<DataSyncImportResultItem & { created?: CreatedPlugin }> {
    const { item, payloadItem, current } = params;
    const failed = (error: string) => ({ key: item.key, status: "failed" as const, error });
    if (!payloadItem) return failed("plugin is missing from the sync payload");
    const extractedPath = resolvePluginSyncPathWithin(
      params.incomingRoot,
      payloadItem.directoryName,
    );
    const manifest = await readPluginManifestInfo(extractedPath);
    if (!manifest) return failed("plugin manifest is missing");
    if (inlinePluginKey(manifest) !== item.key) {
      return failed("plugin id does not match the sync key");
    }
    // 防御：来源端导出已排除 data/，这里再删一次，保证不会带入或覆盖目标端的运行数据。
    await rm(join(extractedPath, PLUGIN_DATA_DIRECTORY), { recursive: true, force: true });
    const existing = current.get(item.key);

    if (item.mode === "createOnly") {
      // 列表加载后目标端出现同 id 插件：不写入，提示刷新后重试。
      if (existing) return { key: item.key, status: "conflict" };
      try {
        const placement = await publishToCreateTarget(
          extractedPath,
          params.targetRoot,
          payloadItem.directoryName,
        );
        return {
          key: item.key,
          status: "created",
          created: { ...placement, manifest, payloadItem },
        };
      } catch (error) {
        return failed(errorMessage(error));
      }
    }

    if (!existing) return { key: item.key, status: "conflict" };
    if (existing.overwriteBlockedReason) {
      return failed(`target cannot be overwritten: ${existing.configuredPath}`);
    }
    // 修复：覆盖是整目录替换，原来不检查 plugins.dirs 中登记在该目录之内的其他插件（例如 suite/child），
    // 替换后这些独立条目被删除，或被来源版本改写（来源也有 child、但用户没勾选 child 时）。
    // 父目录哈希包含子目录，expectedTargetHash 防不住。现在在哈希检查之前拒绝：该项失败，目录不动。
    const nested = [...current.values()].find(
      (plugin) =>
        plugin !== existing && isPathWithin(existing.configuredPath, plugin.configuredPath),
    );
    if (nested) {
      return failed(`target directory contains another plugin: ${nested.configuredPath}`);
    }
    const currentHash = await hashDirectoryContent(existing.configuredPath, CONTENT_OPTIONS);
    if (!item.expectedTargetHash || currentHash !== item.expectedTargetHash) {
      return { key: item.key, status: "conflict" };
    }
    // 覆盖：新目录已解压在同盘临时目录。原目录改名为备份，备份里的 data/ 移进新目录，再把新目录换上；
    // 换上失败时把 data/ 和备份改回原位，目标保持原样。启用状态和 options 在 config.json 中，覆盖不改。
    const backupPath = join(params.tempRoot, `backup-${params.index}`);
    const backupData = join(backupPath, PLUGIN_DATA_DIRECTORY);
    const incomingData = join(extractedPath, PLUGIN_DATA_DIRECTORY);
    try {
      await rename(existing.configuredPath, backupPath);
    } catch (error) {
      return failed(errorMessage(error));
    }
    let dataMoved = false;
    try {
      try {
        await rename(backupData, incomingData);
        dataMoved = true;
      } catch (error) {
        // 目标端没有 data/：直接换上新目录（不先 existsSync 再改名）。
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      await publishDirectoryOwned(extractedPath, existing.configuredPath);
      return { key: item.key, status: "updated" };
    } catch (error) {
      const message = errorMessage(error);
      // 修复：还原失败时异常原来直接抛出，finally 删除临时目录，备份（原内容）和 data/ 随之丢失。
      // 现在逐步还原，哪一步失败就保留临时目录，该项失败并在原因中写明内容所在位置。
      const kept: string[] = [];
      if (dataMoved) {
        await rename(incomingData, backupData).catch(() => {
          kept.push(`plugin data kept at ${incomingData}`);
        });
      }
      await publishDirectoryOwned(backupPath, existing.configuredPath).catch(() => {
        kept.push(`original content kept at ${backupPath}`);
      });
      if (kept.length === 0) return failed(message);
      params.keepTempRoot();
      logger.error(undefined, "插件覆盖失败且还原失败，已保留临时目录", {
        target: existing.configuredPath,
        kept,
        error: message,
      });
      return failed(`${message}; restoring the original failed, ${kept.join(", ")}`);
    }
  }

  return {
    async listSyncItems() {
      const plugins = await resolveInlinePlugins();
      return {
        items: await Promise.all([...plugins.values()].map((plugin) => listItem(plugin))),
        homeDir: resolveUserHomeDir(),
      };
    },

    async getSyncContentHashes(params) {
      const plugins = await resolveInlinePlugins();
      const hashes: Record<string, string> = {};
      await Promise.all(
        params.keys.map(async (key) => {
          const plugin = plugins.get(key);
          const hash = plugin ? await hashPlugin(plugin) : undefined;
          if (hash) hashes[key] = hash;
        }),
      );
      return { hashes };
    },

    async checkSyncWriteAccess() {
      // 新建要写插件目录和 config.json 的 plugins.dirs。
      return await checkRemoteSyncDirectoriesWriteAccess([
        getUserZcodePluginRoot(),
        dirname(getUserZcodeConfigPath()),
      ]);
    },

    async exportSyncItems(params) {
      const plugins = await resolveInlinePlugins();
      const usedDirectoryNames = new Set<string>();
      const selected = await Promise.all(
        params.keys.map(async (key) => {
          const plugin = plugins.get(key);
          if (!plugin) throw new Error(`plugin sync item not found: ${key}`);
          const scan = await scanDirectoryContent(plugin.contentRoot, CONTENT_OPTIONS);
          if (scan.totalBytes > maxItemBytes) {
            throw new Error(`plugin exceeds the size limit: ${scan.totalBytes}/${maxItemBytes}`);
          }
          if (scan.containsSymlink) throw new Error(`plugin contains a symbolic link: ${key}`);
          return plugin;
        }),
      );
      const items = selected.map((plugin) => {
        let directoryName = toSafeDirectoryName(
          basename(plugin.contentRoot) || plugin.manifest.name,
        );
        if (usedDirectoryNames.has(directoryName)) {
          directoryName = toSafeDirectoryName(
            `${directoryName}-${createShortHash(plugin.contentRoot).slice(0, 8)}`,
          );
        }
        usedDirectoryNames.add(directoryName);
        return { plugin, directoryName };
      });
      // 逐个顶层条目打包，跳过 data/。
      const entries = (
        await Promise.all(
          items.map(async ({ plugin, directoryName }) =>
            (await readdir(plugin.contentRoot))
              .filter((name) => name !== PLUGIN_DATA_DIRECTORY)
              .map((name) => ({
                sourcePath: join(plugin.contentRoot, name),
                archivePath: `${directoryName}/${name}`,
              })),
          ),
        )
      ).flat();
      const archive = await createPluginSyncArchive({
        entries,
        metadata: {
          plugins: items.map(({ plugin, directoryName }) => ({
            name: plugin.manifest.name,
            pluginId: plugin.manifest.pluginId,
            directoryName,
          })),
        },
      });
      if (archive.byteLength > maxItemBytes) {
        throw new Error(`plugin sync archive exceeds limit: ${archive.byteLength}/${maxItemBytes}`);
      }
      return {
        archive,
        sourceHomeDir: resolveUserHomeDir(),
        items: items.map(({ plugin, directoryName }) => ({
          key: plugin.key,
          pluginId: plugin.manifest.pluginId,
          directoryName,
          enabled: plugin.enabled,
          options: pickPortablePluginOptions(plugin.options, plugin.manifest.userConfig),
        })),
      };
    },

    async importSyncItems(params) {
      if (params.payload.archive.byteLength > maxItemBytes) {
        throw new Error(
          `plugin sync archive exceeds limit: ${params.payload.archive.byteLength}/${maxItemBytes}`,
        );
      }
      const targetRoot = getUserZcodePluginRoot();
      await mkdir(targetRoot, { recursive: true });
      // 临时目录放在插件根内，保证与目标同盘，rename 是原子替换。插件只按 plugins.dirs 发现，点目录不会被读到。
      const tempRoot = join(targetRoot, `.sync-tmp-${randomUUID()}`);
      const incomingRoot = join(tempRoot, "incoming");
      let keepTempRoot = false;
      try {
        await extractPluginSyncArchive(params.payload.archive, incomingRoot, {
          maxExtractedBytes: maxItemBytes,
        });
        const current = await resolveInlinePlugins();
        const payloadByKey = new Map(params.payload.items.map((item) => [item.key, item]));
        const results: Array<DataSyncImportResultItem & { created?: CreatedPlugin }> = [];
        for (const [index, item] of params.items.entries()) {
          results.push(
            await importOne({
              item,
              index,
              payloadItem: payloadByKey.get(item.key),
              incomingRoot,
              tempRoot,
              targetRoot,
              current,
              keepTempRoot: () => {
                keepTempRoot = true;
              },
            }),
          );
        }
        await registerCreatedPlugins(results);
        return { results: results.map(({ created: _created, ...result }) => result) };
      } finally {
        if (!keepTempRoot) await rm(tempRoot, { recursive: true, force: true });
      }
    },
  };
}
