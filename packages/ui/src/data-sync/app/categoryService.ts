import type { IDataSyncCategoryService, IServiceAccessor } from "@tcode/services";
import type { UserConfigSyncCategory, UserConfigSyncPayloadMap } from "@tcode/shared";

/** 只适配统一RPC的category参数；旧目标缺能力明确失败，不能落回本机执行。 */
export function bindUserConfigSyncCategory<C extends UserConfigSyncCategory>(
  services: IServiceAccessor,
  category: C,
): IDataSyncCategoryService<UserConfigSyncPayloadMap[C]> {
  const channel = services.userConfigSyncService;
  const unavailable = () => {
    throw Object.assign(new Error("目标环境尚不支持统一数据同步，请更新目标运行时"), {
      code: "data_sync_unavailable",
    });
  };
  return {
    listSyncItems: () => (channel ? channel.listSyncItems({ category }) : unavailable()),
    getSyncContentHashes: (params) =>
      channel ? channel.getSyncContentHashes({ category, ...params }) : unavailable(),
    checkSyncWriteAccess: () =>
      channel ? channel.checkSyncWriteAccess({ category }) : unavailable(),
    exportSyncItems: (params) =>
      channel ? channel.exportSyncItems({ category, ...params }) : unavailable(),
    importSyncItems: ({ payload, items }) =>
      channel
        ? channel.importSyncItems({
            category,
            payload,
            items,
          })
        : unavailable(),
  };
}
