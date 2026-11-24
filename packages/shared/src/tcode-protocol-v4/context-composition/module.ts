/**
 * context-composition 模块清单（architecture-governance managed 模块）。
 * 包含 v4 共享契约、CLI 分类/预演/投影以及 services 客户端查询边界。
 */
export const contextCompositionModule = {
  id: "context-composition",
  requires: ["rpc", "services", "shared", "tcode-cli"],
  provides: ["context-composition"],
  publicEntrypoints: ["contract.ts"],
} as const;
