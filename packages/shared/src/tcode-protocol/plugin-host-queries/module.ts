/**
 * plugin-host-queries 模块清单（architecture-governance managed 模块）。
 * 包含 shared 线格式契约、CLI 敏感选项适配器/协议以及 services 客户端查询边界。
 */
export const pluginHostQueriesModule = {
  id: "plugin-host-queries",
  requires: ["services", "shared", "tcode-cli"],
  provides: ["plugin-host-queries"],
  publicEntrypoints: ["contract.ts"],
} as const;
