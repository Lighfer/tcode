import {
  createHubPluginMarketplaceDefault,
  readProductEndpointEnv,
  resolveRuntimeTCodeEndpointOrigin,
  TCODE_HUB_PLUGIN_MARKETPLACE_ID,
  TCODE_HUB_PLUGIN_MARKETPLACE_PATH,
  TCODE_APP_VERSION_ENV,
  TCODE_HOST_ELECTRON_VERSION_ENV,
} from "@tcode/shared";
import type { KnownMarketplaceRecord } from "./marketplace.js";

function isSeededHubSource(
  source: KnownMarketplaceRecord["source"],
): source is { source: "url"; url: string } {
  if (source.source !== "url") return false;
  try {
    return new URL(source.url).pathname === TCODE_HUB_PLUGIN_MARKETPLACE_PATH;
  } catch {
    return false;
  }
}

export function isRuntimeHubMarketplaceRecord(record: KnownMarketplaceRecord): boolean {
  return (
    record.id === TCODE_HUB_PLUGIN_MARKETPLACE_ID &&
    isRuntimeHubMarketplaceUrl(record.source.source === "url" ? record.source.url : "")
  );
}
export function isRuntimeHubMarketplaceUrl(url: string): boolean {
  try {
    return (
      url ===
      createHubPluginMarketplaceDefault(resolveRuntimeTCodeEndpointOrigin(readProductEndpointEnv()))
        .source
    );
  } catch {
    return false;
  }
}

/** 仅初始精确Hub目录请求附带真实宿主事实；普通市场不能注入或转发此内部兼容头。 */
export function buildHubMarketplaceRuntimeHeaders(
  url: string,
  headers?: Record<string, string>,
): Record<string, string> | undefined {
  const filtered = Object.fromEntries(
    Object.entries(headers ?? {}).filter(
      ([name]) => name.toLowerCase() !== "x-tcode-plugin-runtime",
    ),
  );
  if (isRuntimeHubMarketplaceUrl(url)) {
    filtered["X-TCode-Plugin-Runtime"] = JSON.stringify({
      appVersion: process.env[TCODE_APP_VERSION_ENV],
      electronVersion: process.env[TCODE_HOST_ELECTRON_VERSION_ENV] || undefined,
      platform: process.platform,
      arch: process.arch,
    });
  }
  return Object.keys(filtered).length ? filtered : undefined;
}

/**
 * 保证已知市场里有指向当前服务端点的 Hub 市场记录。
 *
 * - 缺失时补种；
 * - 记录仍是自动补种的形态（路径为 Hub 清单路径）但端点已变化时改写 source，
 *   并清空 lastUpdated 与刷新失败：旧清单里的 zip 地址仍指向旧端点，必须重新拉取；
 * - 用户手工指向其它地址的记录不改动，避免覆盖用户的显式选择。
 *
 * 端点环境变量非法时视为无法确定 Hub 地址，保持原状而不是让整个插件管理不可用。
 */
export function reconcileHubMarketplaceRecord(
  records: readonly KnownMarketplaceRecord[],
  now: string,
  env: Record<string, string | undefined> = readProductEndpointEnv(),
): { records: KnownMarketplaceRecord[]; changed: boolean } {
  let defaults: ReturnType<typeof createHubPluginMarketplaceDefault>;
  try {
    defaults = createHubPluginMarketplaceDefault(resolveRuntimeTCodeEndpointOrigin(env));
  } catch {
    return { records: [...records], changed: false };
  }
  const url = defaults.source!;
  const next = [...records];
  const index = next.findIndex((record) => record.id === TCODE_HUB_PLUGIN_MARKETPLACE_ID);
  if (index === -1) {
    next.push({
      id: defaults.id,
      source: { source: "url", url },
      name: defaults.name,
      description: defaults.description,
      addedAt: now,
      pluginCount: defaults.pluginCount,
    });
    return { records: next, changed: true };
  }
  const existing = next[index]!;
  if (
    isSeededHubSource(existing.source) &&
    existing.source.url === url &&
    existing.lastRefreshFailure
  ) {
    // 旧版本留下的可选 Hub 健康告警在升级时清除，个人来源的诊断仍保留。
    const { lastRefreshFailure: _failure, ...rest } = existing;
    next[index] = rest;
    return { records: next, changed: true };
  }
  if (!isSeededHubSource(existing.source) || existing.source.url === url) {
    return { records: next, changed: false };
  }
  const { lastUpdated: _lastUpdated, lastRefreshFailure: _lastRefreshFailure, ...rest } = existing;
  next[index] = { ...rest, source: { source: "url", url } };
  return { records: next, changed: true };
}
