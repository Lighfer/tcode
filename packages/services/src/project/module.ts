/** 目录有效性、创建准备和项目命令由同一 Host 服务拥有。 */
export const projectModule = {
  id: "project",
  requires: ["project-storage", "services", "shared", "rpc"],
  provides: ["project"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
