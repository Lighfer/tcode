import {
  describeMarketplacePlugin,
  ensureDefaultPluginMarketplaces,
} from "@tcode/adapters/plugins";

/** 默认市场初始化也属于懒写，只能在详情缺失分支取得同一写锁后执行。 */
export function describePluginFromStorage(input: {
  pluginStorageRoot: string;
  marketplace: string;
  pluginName: string;
  withWriteLock?: <T>(write: () => Promise<T>) => Promise<T>;
}) {
  return describeMarketplacePlugin({
    marketplace: input.marketplace,
    name: input.pluginName,
    storageRoot: input.pluginStorageRoot,
    withWriteLock: (write) =>
      (input.withWriteLock ?? ((task) => task()))(async () => {
        await ensureDefaultPluginMarketplaces(input.pluginStorageRoot);
        return write();
      }),
  });
}
