import { buildRemoteWorkspaceIdentity, type TCodeSavedWorkflowRun } from "@tcode/shared";
import type { ProjectDirectoryView } from "@/project-sidebar/contract.js";
import type { AutomationWorkspaceOption } from "@/settings/automationWorkspaceOptions.js";

/** 文件定义可共享，运行归属只认所属 Host 已持久化的父任务，不认 cwd 的第一个匹配项目。 */
export function selectProjectWorkflowRuns(
  runs: readonly TCodeSavedWorkflowRun[],
  project: AutomationWorkspaceOption,
  findTask?: ProjectDirectoryView["findTask"],
): TCodeSavedWorkflowRun[] {
  if (!findTask) return project.projectId ? [] : [...runs];
  return runs.filter((run) => {
    const cwd = run.cwd ?? project.workspacePath;
    const identity = project.remoteTarget
      ? buildRemoteWorkspaceIdentity(cwd, project.remoteTarget)
      : cwd === project.workspacePath
        ? project.workspaceIdentity
        : undefined;
    // 没有目标地址的远端身份不能因 cwd 变化退化成一次本机查询。
    if (project.workspaceIdentity && !identity) return false;
    const owner = run.parentSessionId ? findTask(cwd, identity, run.parentSessionId) : undefined;
    return (owner?.task.projectId ?? null) === (project.projectId ?? null);
  });
}
