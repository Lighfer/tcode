import {
  parseAgentProfileFromMarkdown,
  type AgentProfile,
  type AgentProfileParseDiagnostic,
  resolveSubagentRuntimeProfiles,
  type SubagentRuntimeState,
  type SubagentRuntimeConfig,
} from "@tcode/shared";

/** 独立 CLI 的磁盘 loader 复用共享纯解析器，保留原文件配置来源。 */
export function parseRuntimeSubagentConfig(configuration: {
  documents: { content: string; path: string; source: "user" | "project"; namespace?: string }[];
  state: SubagentRuntimeState;
}) {
  const profiles: AgentProfile[] = [];
  const diagnostics: AgentProfileParseDiagnostic[] = [];
  for (const document of configuration.documents) {
    const result = parseAgentProfileFromMarkdown(document);
    if (result.diagnostic) diagnostics.push(result.diagnostic);
    if (!result.profile) continue;
    // 附加目录使用限定名称；权限过滤仍由共享 Markdown 解析器按 project 来源执行。
    profiles.push(
      document.namespace
        ? { ...result.profile, name: `${document.namespace}/${result.profile.name}` }
        : result.profile,
    );
  }
  return {
    ...resolveSubagentRuntimeProfiles(profiles, configuration.state),
    diagnostics,
  };
}

/** Host 已完成纯解析；失败回退不能混入旧模板或磁盘覆盖。 */
export function subagentProfilesFromSnapshot(snapshot: SubagentRuntimeConfig) {
  return snapshot.kind === "ready"
    ? {
        ...snapshot,
        builtInModelInheritParent: snapshot.builtInModelInheritParent ?? [],
      }
    : {
        profiles: [],
        builtInModelSelectionOverrides: {},
        builtInModelInheritParent: [],
        pluginAgentModelSelectionOverrides: {},
      };
}
