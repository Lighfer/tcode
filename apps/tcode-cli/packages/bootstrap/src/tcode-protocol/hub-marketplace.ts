import {
  ensureDefaultPluginMarketplaces,
  loadKnownMarketplacesSync,
  loadMarketplaceManifestSync,
  updateMarketplace,
} from "@tcode/adapters/plugins";
import type { Logger } from "@tcode/contracts";
import { TCODE_HUB_PLUGIN_MARKETPLACE_ID } from "@tcode/shared";
import { withPluginStorageLock } from "../lib/plugin-storage-lock.js";

/**
 * 清单缓存超过该时长即视为陈旧，下一次打开商店时重新拉取，管理员新发布的插件才会出现。
 * Hub 替换插件包后旧清单里的下载地址随即失效，因此窗口取一分钟以缩短失效时间；
 * 清单只有几 KB，内网拉取成本可以忽略。
 */
export const HUB_MARKETPLACE_STALE_MS = 60_000;
/** 上次拉取失败后的退避时长，避免 Hub 不可达时每次打开商店都等待超时。 */
const HUB_MARKETPLACE_RETRY_MS = 5 * 60_000;
/** 拉取本身的超时，同时也是打开商店最多为此额外等待的时间。 */
export const HUB_MARKETPLACE_REFRESH_TIMEOUT_MS = 4_000;

const retryNotBefore = new Map<string, number>();
const inflight = new Map<string, Promise<void>>();

function needsRefresh(pluginStorageRoot: string, now: number): boolean {
  const record = loadKnownMarketplacesSync(pluginStorageRoot).find(
    (candidate) => candidate.id === TCODE_HUB_PLUGIN_MARKETPLACE_ID,
  );
  // 没有登记（服务端点配置非法时不会补种）就没有可刷新的对象。
  if (!record) return false;
  if (!record.lastUpdated || !loadMarketplaceManifestSync(pluginStorageRoot, record.id))
    return true;
  return now - Date.parse(record.lastUpdated) >= HUB_MARKETPLACE_STALE_MS;
}

async function refreshHubMarketplace(pluginStorageRoot: string, logger?: Logger): Promise<void> {
  const signal = AbortSignal.timeout(HUB_MARKETPLACE_REFRESH_TIMEOUT_MS);
  try {
    const updated = await withPluginStorageLock(pluginStorageRoot, () =>
      updateMarketplace({
        marketplace: TCODE_HUB_PLUGIN_MARKETPLACE_ID,
        signal,
        storageRoot: pluginStorageRoot,
      }),
    );
    // 可选 Hub 失败返回空列表，此时进入静默退避，不持久化健康告警。
    if (updated.length > 0) {
      retryNotBefore.delete(pluginStorageRoot);
      return;
    }
  } catch (error) {
    logger?.debug("Hub 插件市场暂不可用，沿用缓存", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  retryNotBefore.set(pluginStorageRoot, Date.now() + HUB_MARKETPLACE_RETRY_MS);
}

function waitAtMost(task: Promise<void>, timeoutMs: number): Promise<void> {
  return new Promise((resolveWait) => {
    const timer = setTimeout(resolveWait, timeoutMs);
    const finish = (): void => {
      clearTimeout(timer);
      resolveWait();
    };
    void task.then(finish, finish);
  });
}

/**
 * 打开插件商店时按需同步 Hub 市场清单：首次或缓存陈旧才拉取，失败后退避，
 * 且不会让商店等待超过拉取超时。Hub 不可达只影响其插件列表，不影响商店的其它内容。
 */
export async function refreshHubMarketplaceIfStale(input: {
  pluginStorageRoot: string;
  logger?: Logger;
}): Promise<void> {
  const { pluginStorageRoot, logger } = input;
  await withPluginStorageLock(pluginStorageRoot, () =>
    ensureDefaultPluginMarketplaces(pluginStorageRoot),
  );
  const now = Date.now();
  if ((retryNotBefore.get(pluginStorageRoot) ?? 0) > now) return;
  let task = inflight.get(pluginStorageRoot);
  if (!task) {
    if (!needsRefresh(pluginStorageRoot, now)) return;
    task = refreshHubMarketplace(pluginStorageRoot, logger).finally(() => {
      inflight.delete(pluginStorageRoot);
    });
    inflight.set(pluginStorageRoot, task);
  }
  await waitAtMost(task, HUB_MARKETPLACE_REFRESH_TIMEOUT_MS + 500);
}
