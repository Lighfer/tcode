/** 用户配置同步适配层；只有原环境文件/配置owner执行写入，五方法分派不保留同步状态。 */
export const dataSyncServiceModule = {
  id: "data-sync-service",
  requires: ["services", "shared"],
  provides: ["user-config-sync-service", "device-sync-state-service"],
  publicEntrypoints: ["index.ts", "contract.ts", "node.ts"],
} as const;
