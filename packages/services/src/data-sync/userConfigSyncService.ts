import {
  PLUGIN_DATA_SYNC_MAX_ITEM_BYTES,
  SKILL_DATA_SYNC_MAX_ITEM_BYTES,
  type UserConfigSyncCategory,
  type UserConfigSyncPayloadMap,
} from "@tcode/shared";
import { createCommandDataSyncMethods } from "./commandDataSync.js";
import type { IDataSyncCategoryService, IUserConfigSyncService } from "./contract.js";
import { createHookDataSyncMethods } from "./hookDataSync.js";
import { createSubagentDataSyncMethods } from "./subagentDataSync.js";
import { createSkillDataSyncMethods } from "./skillDataSync.js";
import { createInlinePluginDataSyncMethods } from "./inlinePluginDataSync.js";
import { createMcpDataSyncMethods } from "./mcpDataSync.js";

type CategoryMethods = {
  [C in UserConfigSyncCategory]: IDataSyncCategoryService<UserConfigSyncPayloadMap[C]>;
};

/** 一个通道承载六类同形用户配置操作；不保存同步队列，未知类别在IO前拒绝。 */
export function createUserConfigSyncService(): IUserConfigSyncService {
  const categories: CategoryMethods = {
    skills: createSkillDataSyncMethods({ maxItemBytes: SKILL_DATA_SYNC_MAX_ITEM_BYTES }),
    plugins: createInlinePluginDataSyncMethods({ maxItemBytes: PLUGIN_DATA_SYNC_MAX_ITEM_BYTES }),
    mcp: createMcpDataSyncMethods(),
    subagents: createSubagentDataSyncMethods(),
    commands: createCommandDataSyncMethods(),
    hooks: createHookDataSyncMethods(),
  };
  function resolve<C extends UserConfigSyncCategory>(category: C): CategoryMethods[C] {
    if (!Object.hasOwn(categories, category))
      throw new Error(`不支持的用户配置同步分类：${String(category)}`);
    return categories[category];
  }
  return {
    listSyncItems: async ({ category }) => resolve(category).listSyncItems(),
    getSyncContentHashes: async ({ category, ...params }) =>
      resolve(category).getSyncContentHashes(params),
    checkSyncWriteAccess: async ({ category }) => resolve(category).checkSyncWriteAccess(),
    exportSyncItems: async ({ category, ...params }) => resolve(category).exportSyncItems(params),
    importSyncItems: async ({ category, ...params }) => resolve(category).importSyncItems(params),
  };
}
