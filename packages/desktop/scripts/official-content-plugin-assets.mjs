/** 开发与生产暂存共用内容清单，确保商店条目、技能正文、脚本和许可证一起发布。 */
export const OFFICIAL_CONTENT_PLUGIN_ASSETS = [
  {
    relativePath: "apps/tcode-cli/packages/visualize-plugin",
    stagedPath: "packages/visualize-plugin",
    requiredSeedPaths: [
      ".tcode-plugin/plugin.json",
      "skills/visualize/SKILL.md",
      "skills/visualize/assets/vendor/manifest.json",
      "skills/visualize/assets/visualize.html",
      "skills/visualize/assets/visualize.css",
      "skills/visualize/scripts/render.py",
      "skills/visualize/scripts/vendor.py",
    ],
  },
  {
    relativePath: "apps/tcode-cli/packages/plugin-creator-plugin",
    stagedPath: "packages/plugin-creator-plugin",
    requiredSeedPaths: [
      ".tcode-plugin/plugin.json",
      "skills/plugin-creator/SKILL.md",
      "skills/plugin-creator/scripts/create-basic-plugin.mjs",
      "skills/plugin-creator/scripts/marketplace-files.mjs",
      "skills/plugin-creator/scripts/upsert-dev-marketplace.mjs",
      "skills/plugin-creator/scripts/scaffold-files.mjs",
      "skills/plugin-creator/scripts/validate-plugin.mjs",
      "skills/plugin-creator/references/plugin-json-spec.md",
      "skills/plugin-creator/references/installing-and-updating.md",
    ],
  },
  {
    relativePath: "apps/tcode-cli/packages/document-skills-plugin",
    stagedPath: "packages/document-skills-plugin",
    requiredSeedPaths: [
      ".tcode-plugin/plugin.json",
      "agents/visual-judge.md",
      "commands/document-skills.md",
      "skills/document-skills/SKILL.md",
      "scripts/check-offline-env.mjs",
      "references/upstream-source.json",
      "package.json",
      "skills/pdf/scripts/offline-render-policy.cjs",
      ...["docx", "pdf", "pptx", "xlsx"].flatMap((skill) => [
        `skills/${skill}/SKILL.md`,
        `skills/${skill}/LICENSE.txt`,
      ]),
      "skills/docx/scripts/document.py",
      "skills/docx/scripts/postcheck.py",
      "skills/pdf/scripts/pdf.py",
      "skills/xlsx/xlsx.py",
    ],
  },
  {
    relativePath: "apps/tcode-cli/packages/skill-creator-plugin",
    stagedPath: "packages/skill-creator-plugin",
    requiredSeedPaths: [
      ".tcode-plugin/plugin.json",
      "skills/skill-creator/SKILL.md",
      "references/upstream-source.json",
    ],
  },
];
