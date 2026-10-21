/** 项目存储只提供同步组织事务；界面通过项目服务读取。 */
export const projectStorageModule = {
  id: "project-storage",
  requires: ["shared", "sqlite-migrations", "services", "session"],
  provides: ["project-storage"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
