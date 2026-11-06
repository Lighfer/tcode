import type { SkillMetadata } from "@tcode/contracts";

const OFFICIAL_MARKETPLACE = "tcode-plugins-official";
const OFFICE_FORMATS: Readonly<Record<string, string>> = {
  documents: "docx",
  pdf: "pdf",
  presentations: "pptx",
  spreadsheets: "xlsx",
};

export { resolveOfficePluginEnabled } from "@tcode/shared";

function officialOfficeFormat(skill: SkillMetadata): string | undefined {
  if (skill.source !== "plugin" || !skill.pluginName) return undefined;
  // 原型属性不是格式名，不能因普通 object 索引命中而进入官方兼容分支。
  if (!Object.hasOwn(OFFICE_FORMATS, skill.pluginName)) return undefined;
  const format = OFFICE_FORMATS[skill.pluginName];
  return format &&
    skill.name === format &&
    skill.pluginId === `${skill.pluginName}@${OFFICIAL_MARKETPLACE}`
    ? format
    : undefined;
}

/** 只兼容旧官方限定名；裸名和当前限定名仍由既有发现顺序匹配。 */
export function matchesLegacyOfficeSkillRequest(
  skill: SkillMetadata,
  requestName: string,
): boolean {
  const format = officialOfficeFormat(skill);
  return format !== undefined && requestName === `document-skills:${format}`;
}

export { hasLegacyOfficeSkillDisabledPath } from "@tcode/shared/node";
