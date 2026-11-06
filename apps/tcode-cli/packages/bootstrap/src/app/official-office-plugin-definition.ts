import type { OfficialPluginDefinition } from "./official-plugin-definition-types.js";
const TCODE_AUTHOR = { name: "TCode" } as const;
/** 四个办公包各自携带完整生产技能与查看运行时，旧聚合仅保留兼容路由。 */
export function officePluginDefinition(
  name: string,
  format: string,
  version: string,
  displayName: string,
): OfficialPluginDefinition {
  return {
    defaultEnabled: true,
    name,
    mcpServerRelativePath: ["dist", "server.mjs"],
    version,
    listing: {
      author: TCODE_AUTHOR,
      category: "productivity",
      displayName,
      displayName_i18n: { "zh-CN": displayName },
    },
    rootCandidates: [
      `packages/${name}-plugin`,
      `../${name}-plugin`,
      `../../${name}-plugin`,
      `../../../${name}-plugin`,
    ],
    runtimeTopLevelPaths: ["dist", "references", "package.json"],
    requiredSeedPaths: [
      ".tcode-plugin/plugin.json",
      "package.json",
      `skills/${format}/SKILL.md`,
      `skills/${format}/LICENSE.txt`,
      "agents/visual-judge.md",
      "scripts/check-offline-env.mjs",
      "references/upstream-source.json",
      "dist/server.mjs",
      "dist/ui/assets.json",
      "dist/ui/panel.html",
      "dist/ui/panel.css",
      "dist/THIRD_PARTY_NOTICES.txt",
    ],
  };
}
