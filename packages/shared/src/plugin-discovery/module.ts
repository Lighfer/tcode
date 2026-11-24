export const pluginInstallInteractionModule = {
  id: "plugin-install-interaction",
  // Phase 2 先只登记 shared 依赖；Phase 3 UI 文件落地后再扩充 ui 依赖与 roots。
  requires: ["shared"],
  provides: ["plugin-install-interaction"],
  publicEntrypoints: ["contract.ts"],
} as const;
