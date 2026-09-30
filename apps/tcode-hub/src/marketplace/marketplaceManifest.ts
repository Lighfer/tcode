import type { PluginRecord } from "../store/plugins.js";

/** 客户端默认登记的 Hub 市场 id，必须与市场清单的 name 一致。 */
export const HUB_MARKETPLACE_ID = "tcode-hub";

export const MARKETPLACE_MANIFEST_URL_PATH = "/marketplace/marketplace.json";
export const MARKETPLACE_ARCHIVE_URL_PREFIX = "/marketplace/plugins";

/** 生成 Claude 兼容的市场清单；zip 下载地址基于客户端实际访问 Hub 所用的对外地址。 */
export function buildMarketplaceManifest(
  plugins: readonly PluginRecord[],
  origin: string,
): Record<string, unknown> {
  return {
    name: HUB_MARKETPLACE_ID,
    description: "TCode Hub 内网插件市场：由管理员发布，内网用户可直接安装。",
    plugins: plugins.map((plugin) => ({
      name: plugin.name,
      version: plugin.version,
      ...(plugin.category ? { category: plugin.category } : {}),
      ...plugin.listing,
      source: {
        source: "url",
        type: "zip",
        url: `${origin}${MARKETPLACE_ARCHIVE_URL_PREFIX}/${plugin.name}/${plugin.sha256}.zip`,
        sha256: plugin.sha256,
        ...(plugin.archivePath ? { path: plugin.archivePath } : {}),
      },
    })),
  };
}
