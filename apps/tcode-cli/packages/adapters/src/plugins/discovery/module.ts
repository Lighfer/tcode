export const pluginDiscoveryModule = {
  id: "plugin-discovery",
  requires: ["tcode-cli", "shared"],
  provides: ["plugin-discovery"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
