/** 项目界面只通过所属 Host 服务读写；清单与架构策略保持一致。 */
export const projectSidebarModule = {
  id: "project-sidebar",
  requires: ["project", "services", "shared", "ui"],
  provides: ["project-sidebar"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
