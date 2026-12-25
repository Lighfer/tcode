import type { OfficialPluginDefinition } from "./official-plugin-definition-types.js";
const TCODE_AUTHOR = { name: "TCode" } as const;
const OFFICE_INVOCATION_PATHS = [
  "scripts/tcode_libreoffice.py",
  "scripts/libreoffice-profile/user/registrymodifications.xcu",
  "scripts/libreoffice-profile/user/basic/script.xlc",
  "scripts/libreoffice-profile/user/basic/dialog.xlc",
  "scripts/libreoffice-profile/user/basic/Standard/script.xlb",
  "scripts/libreoffice-profile/user/basic/Standard/dialog.xlb",
  "scripts/libreoffice-profile/user/basic/Standard/TCode.xba",
] as const;

/**
 * 办公包商店条目的多语言说明。设置页与输入框“+”菜单只读商店条目的 description_i18n，缺失时会回退到
 * manifest 里写着“published as an official ZCode plugin”的英文原句；内容必须与各包 manifest 的
 * description_i18n 一致，由 official-office-plugin-descriptions.test.ts 核对。
 */
const OFFICE_DESCRIPTIONS_I18N: Record<string, Record<string, string>> = {
  documents: {
    en: "Word document production skills for DOCX: create, edit, format, review, and comment. View Word files in a side panel: reference passages in chat, and the agent can read, search, point at and capture them.",
    "zh-CN":
      "面向 DOCX 的 Word 文档制作技能：创建、编辑、排版、审阅与批注；并可在侧栏查看 Word 文件，把内容引用到对话，Agent 可以阅读、搜索、定位高亮并截取画面。",
  },
  pdf: {
    en: "PDF production skills: typeset and render reports, resumes, posters, and covers to PDF. View PDFs in a side panel: reference passages in chat, and the agent can read, search, point at and capture pages.",
    "zh-CN":
      "PDF 制作技能：报告、简历、海报、封面的排版与渲染输出；并可在侧栏查看 PDF，把内容引用到对话，Agent 可以阅读、搜索、定位高亮并截取页面。",
  },
  presentations: {
    en: "Presentation production skills for PPTX: create, edit, and lay out decks. View decks in a side panel: reference slides in chat, and the agent can read, search, point at and capture them.",
    "zh-CN":
      "面向 PPTX 的演示文稿制作技能：创建、编辑与排版；并可在侧栏查看演示文稿，把幻灯片引用到对话，Agent 可以阅读、搜索、定位高亮并截取画面。",
  },
  spreadsheets: {
    en: "Spreadsheet skills for XLSX: create, edit, analyze, chart, and convert workbooks. View workbooks in a side panel: reference cells in chat, and the agent can read, search, point at and capture them.",
    "zh-CN":
      "面向 XLSX 的电子表格技能：创建、编辑、分析、图表与格式转换；并可在侧栏查看工作簿，把单元格引用到对话，Agent 可以阅读、搜索、定位高亮并截取画面。",
  },
};

/** 四个办公包各自携带完整生产技能与查看运行时，旧聚合仅保留兼容路由。 */
export function officePluginDefinition(
  name: string,
  format: string,
  version: string,
  displayName: string,
): OfficialPluginDefinition {
  return {
    componentTypes: ["ui"],
    defaultEnabled: true,
    name,
    mcpServerRelativePath: ["dist", "server.mjs"],
    version,
    listing: {
      author: TCODE_AUTHOR,
      category: "productivity",
      displayName,
      displayName_i18n: { "zh-CN": displayName },
      description_i18n: OFFICE_DESCRIPTIONS_I18N[name],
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
      `skills/${format}-viewer/SKILL.md`,
      `skills/${format}/env_setup/setup.md`,
      "scripts/check-offline-env.mjs",
      ...OFFICE_INVOCATION_PATHS,
      "references/upstream-source.json",
      "dist/server.mjs",
      "dist/ui/assets.json",
      "dist/ui/panel.html",
      "dist/ui/panel.css",
      "dist/THIRD_PARTY_NOTICES.txt",
    ],
  };
}
