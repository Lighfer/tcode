import type { CatalogModelInfo } from "./modelInfoCatalog.js";
const providerInfoCache = new Map<string, CatalogModelInfo>();
export function rememberProviderModelInfo(
  providerId: string,
  info: Readonly<Record<string, CatalogModelInfo>>,
): void {
  for (const [modelId, value] of Object.entries(info))
    providerInfoCache.set(JSON.stringify([providerId, modelId]), value);
}
export function cachedProviderModelInfo(
  providerId: string,
  modelId: string,
): CatalogModelInfo | undefined {
  return providerInfoCache.get(JSON.stringify([providerId, modelId]));
}
/** 只保留供应商自身返回的模型信息，远端公共模型目录已退役。 */
export async function enrichProviderModelInfo(
  providerInfo: Readonly<Record<string, CatalogModelInfo>>,
  _modelIds: readonly string[],
  _fetchImpl?: typeof fetch,
): Promise<Record<string, CatalogModelInfo>> {
  return { ...providerInfo };
}
