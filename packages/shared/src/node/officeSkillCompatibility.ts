import { posix, win32 } from "node:path";

/** 办公兼容只读取真实技能来源、精确官方标识与缓存路径，不依赖CLI领域类型。 */
export interface OfficialOfficeSkillPath {
  source?: string;
  pluginName?: string;
  pluginId?: string;
  name: string;
  path: string;
}

const OFFICIAL_MARKETPLACE = "tcode-plugins-official";
const OFFICE_FORMATS: Readonly<Record<string, string>> = {
  documents: "docx",
  pdf: "pdf",
  presentations: "pptx",
  spreadsheets: "xlsx",
};
function officialOfficeFormat(skill: OfficialOfficeSkillPath): string | undefined {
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

/** 旧缓存路径即使已不存在也保留禁用事实；只在同一官方缓存根和格式内继承。 */
export function hasLegacyOfficeSkillDisabledPath(
  skill: OfficialOfficeSkillPath,
  disabledPaths: Iterable<string>,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const format = officialOfficeFormat(skill);
  if (!format) return false;
  const paths = platform === "win32" ? win32 : posix;
  const compare = (value: string) => (platform === "win32" ? value.toLowerCase() : value);
  const current = paths.resolve(skill.path);
  const formatRoot = paths.dirname(current);
  const skillsRoot = paths.dirname(formatRoot);
  const versionRoot = paths.dirname(skillsRoot);
  const pluginRoot = paths.dirname(versionRoot);
  const marketplaceRoot = paths.dirname(pluginRoot);
  if (
    compare(paths.basename(current)) !== compare("SKILL.md") ||
    compare(paths.basename(formatRoot)) !== compare(format) ||
    paths.basename(skillsRoot) !== "skills" ||
    paths.basename(pluginRoot) !== skill.pluginName ||
    paths.basename(marketplaceRoot) !== OFFICIAL_MARKETPLACE ||
    paths.basename(paths.dirname(marketplaceRoot)) !== "cache"
  )
    return false;

  for (const disabled of disabledPaths) {
    const relative = paths.relative(compare(marketplaceRoot), compare(paths.resolve(disabled)));
    const parts = relative.split(paths.sep);
    if (
      parts.length === 5 &&
      parts[0] === "document-skills" &&
      parts[1] &&
      parts[2] === "skills" &&
      parts[3] === format &&
      parts[4] === compare("SKILL.md")
    )
      return true;
  }
  return false;
}
