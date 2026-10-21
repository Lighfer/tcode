import type { SkillMetadata, SkillRoot } from "@tcode/contracts";

/** 插件使用原限定名，附加目录使用目录命名空间，两者不改变磁盘上的技能名称。 */
export async function resolveSkillAlias(
  skillName: string,
  root: SkillRoot,
  readPluginName: (path: string) => Promise<string | undefined>,
): Promise<Pick<SkillMetadata, "pluginId" | "pluginName" | "qualifiedName"> | undefined> {
  if (root.source !== "plugin")
    return root.namespace ? { qualifiedName: `${root.namespace}/${skillName}` } : undefined;
  const pluginName = await readPluginName(root.path);
  return pluginName
    ? {
        ...(root.pluginId ? { pluginId: root.pluginId } : {}),
        pluginName,
        qualifiedName: `${pluginName}:${skillName}`,
      }
    : undefined;
}
