import type { TCodeTaskMeta } from "@tcode/shared";
import type { TaskNavEntry } from "@/lib/taskNavigationHistory.js";
import type { TaskEntityKey } from "@/lib/taskQueryCache.js";
import { buildTaskEntityKey } from "@/lib/taskQueryCache.js";

export function taskNavigationTargetExists(params: {
  entry: TaskNavEntry;
  activeTaskId?: string | null;
  visibleTasks: readonly Pick<TCodeTaskMeta, "taskId">[];
  taskMetaByEntityKey: Record<TaskEntityKey, TCodeTaskMeta>;
}): boolean {
  // 任务时间线不一定写入列表缓存；目标身份仍选中的会话不能被历史导航误删。
  // 调用方须从 entry 对应的工作区身份读取 activeTaskId，避免同路径远端串用。
  if (params.activeTaskId === params.entry.taskId) {
    return true;
  }
  if (params.visibleTasks.some((task) => task.taskId === params.entry.taskId)) {
    return true;
  }

  const cachedTask = params.taskMetaByEntityKey[buildTaskEntityKey(params.entry)];
  if (!cachedTask) {
    return false;
  }

  // 任务列表迁到 task query cache 后，旧 taskListCache 可能为空。
  // 后退/前进不能只看旧 visibleTasks，否则会把真实存在的历史目标误删，表现成按钮点了没反应。
  return cachedTask.taskId === params.entry.taskId;
}
