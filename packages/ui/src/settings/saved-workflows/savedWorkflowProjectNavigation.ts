import { getRemoteWorkspaceHostIdentity, resolveWorkspaceKey } from "@tcode/shared";
import type { ProjectSourceSnapshot } from "@/project-sidebar/index.js";
import {
  resolveAutomationWorkspaceSelectionKey,
  type AutomationWorkspaceOption,
} from "@/settings/automationWorkspaceOptions.js";

/** 深链的工作区 key 是原工作区身份；其他 Host 的加载结果不能代替目标来源就绪。 */
export function isSavedWorkflowProjectNavigationReady(
  snapshots: readonly ProjectSourceSnapshot[] | undefined,
  target: { scope?: "project" | "global"; workspaceKey?: string } | null | undefined,
): boolean {
  if (!snapshots || !target || target.scope === "global") return true;
  const hostId = getRemoteWorkspaceHostIdentity(target.workspaceKey ?? "") ?? "local";
  return snapshots.some(
    (snapshot) =>
      snapshot.source.key === hostId && snapshot.online && !snapshot.loading && !snapshot.error,
  );
}

/** 新深链携带项目证明；旧深链只读原目录，后续创建动作保持未归类。 */
export function resolveSavedWorkflowProjectNavigation(
  projects: readonly AutomationWorkspaceOption[],
  legacyWorkspaces: readonly AutomationWorkspaceOption[],
  target: { workspaceKey: string; projectId?: string | null },
  unclassifiedLabel: string,
): AutomationWorkspaceOption | null {
  const matchesAddress = (project: AutomationWorkspaceOption) =>
    resolveAutomationWorkspaceSelectionKey(project) === target.workspaceKey ||
    resolveWorkspaceKey(project) === target.workspaceKey;
  if (target.projectId)
    return (
      projects.find(
        (project) => project.projectId === target.projectId && matchesAddress(project),
      ) ?? null
    );
  const legacy = projects.find(matchesAddress) ?? legacyWorkspaces.find(matchesAddress);
  return legacy ? { ...legacy, projectId: null, label: unclassifiedLabel } : null;
}
