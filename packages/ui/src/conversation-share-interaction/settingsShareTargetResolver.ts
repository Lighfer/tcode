import type { ConversationShareManagedItem } from "@tcode/shared";
import type {
  IProjectService,
  IWindowControllerService,
  TCodeTaskListKind,
  TCodeTaskListWorkspaceScope,
} from "@tcode/services";
import type { SettingsShareTaskTarget } from "@/conversation-share-interaction/SettingsShareManagementRow.js";

/** 从本地工作区 tab、项目树与 Host 任务列表解析每条分享对应的可跳转本地会话目标。 */
export async function resolveSettingsShareTargets(params: {
  page: readonly ConversationShareManagedItem[];
  taskIds: readonly string[];
  workspaceTabs: ReadonlyArray<{ workspacePath: string; workspaceIdentity?: string }>;
  projectTasks?: ReadonlyArray<{
    taskId: string;
    workspacePath: string;
    workspaceIdentity?: string;
  }>;
  projectService?: Pick<IProjectService, "readTree">;
  controller?: Pick<IWindowControllerService, "listTaskList">;
}): Promise<Map<string, SettingsShareTaskTarget>> {
  const { taskIds, workspaceTabs, projectTasks, projectService, controller } = params;
  const resolvedMap = new Map<string, SettingsShareTaskTarget>();
  const scopeMap = new Map<string, TCodeTaskListWorkspaceScope>();

  const registerScope = (workspacePath: string, workspaceIdentity?: string) => {
    const normalizedPath = workspacePath.trim();
    const normalizedIdentity = workspaceIdentity?.trim() || undefined;
    if (!normalizedPath) return;
    const key = normalizedIdentity || normalizedPath;
    if (!scopeMap.has(key)) {
      scopeMap.set(key, {
        workspacePath: normalizedPath,
        ...(normalizedIdentity ? { workspaceIdentity: normalizedIdentity } : {}),
      });
    }
  };

  for (const tab of workspaceTabs) {
    registerScope(tab.workspacePath, tab.workspaceIdentity);
  }

  const requestedSet = new Set(taskIds);
  const treeTasks =
    projectTasks ??
    (projectService ? (await projectService.readTree({ includeDeletedTasks: false })).tasks : []);

  for (const task of treeTasks) {
    registerScope(task.workspacePath, task.workspaceIdentity);
    if (requestedSet.has(task.taskId) && !resolvedMap.has(task.taskId)) {
      resolvedMap.set(task.taskId, {
        workspacePath: task.workspacePath,
        ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
        taskId: task.taskId,
      });
    }
  }

  const workspaceScopes = Array.from(scopeMap.values());
  if (controller && workspaceScopes.length > 0 && resolvedMap.size < taskIds.length) {
    const kinds: readonly TCodeTaskListKind[] = ["active", "pinned", "archived"];
    for (const kind of kinds) {
      const missingIds = taskIds.filter((id) => !resolvedMap.has(id));
      if (missingIds.length === 0) break;
      const result = await controller.listTaskList({
        kind,
        workspaceScopes,
        sortBy: "updated",
        taskIds: missingIds,
      });
      for (const task of result.items) {
        if (!resolvedMap.has(task.taskId)) {
          resolvedMap.set(task.taskId, {
            workspacePath: task.workspacePath,
            ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
            taskId: task.taskId,
          });
        }
      }
    }
  }

  return resolvedMap;
}
