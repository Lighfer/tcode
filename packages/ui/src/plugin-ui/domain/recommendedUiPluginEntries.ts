import type { ClientConfigSnapshot } from "@tcode/shared";
import type { PluginUiSurfaceEntry } from "@tcode/services";
import type { StorePluginItem } from "@/settings/pluginStoreListing.js";

/** Hub决定推荐顺序；已安装的非推荐面板继续保留，安装态只取当前服务目录。 */
export function buildRecommendedUiPluginEntries(
  items: readonly StorePluginItem[],
  recommendations: NonNullable<ClientConfigSnapshot["uiPluginRecommendations"]>,
  surfaces: readonly PluginUiSurfaceEntry[],
) {
  const candidates = [
    ...recommendations,
    ...surfaces.map((surface) => ({ pluginId: surface.pluginId, surfaceId: surface.id })),
  ];
  const seen = new Set<string>();
  const entries = candidates.flatMap((entry) => {
    const key = JSON.stringify([entry.pluginId, entry.surfaceId]);
    const item = items.find((candidate) => candidate.id === entry.pluginId);
    if (!item || seen.has(key)) return [];
    seen.add(key);
    return [
      {
        ...entry,
        item,
        surface: surfaces.find(
          (surface) => surface.pluginId === entry.pluginId && surface.id === entry.surfaceId,
        ),
      },
    ];
  });
  return entries.sort((left, right) => Number(right.item.installed) - Number(left.item.installed));
}
