import { selectProjectUnreadTasks } from "./unreadTasks.js";
import type { ProjectTask, ProjectTree, VirtualProject } from "@tcode/services";
import { getRemoteWorkspaceHostIdentity, type WindowUnreadProjection } from "@tcode/shared";
import type { ProjectSourceSnapshot } from "./contract.js";
import { logger } from "@/logger.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";
import { onTaskNavigationCommitted } from "@/store/tcodeSessionStoreNavigation.js";

/** 桌面沿用本机新建；直接连接远端的 Web 使用其根服务，不把写入转到其他 attachment。 */
export function resolveProjectCreationSource(
  snapshots: readonly ProjectSourceSnapshot[],
  workspaceIdentity?: string,
): ProjectSourceSnapshot | undefined {
  const hostId = workspaceIdentity ? getRemoteWorkspaceHostIdentity(workspaceIdentity) : null;
  const snapshot =
    snapshots.find((item) => item.source.key === "local") ??
    snapshots.find(
      (item) => !item.source.remoteSessionId && (!hostId || item.source.key === hostId),
    );
  return snapshot?.online && !snapshot.loading && !snapshot.error ? snapshot : undefined;
}

/** 已成功读取的 Host 投影继续负责展示；刷新、断线或失败不能把同一任务交回旧目录列表。 */
export function hasProjectSourceTree(snapshot: ProjectSourceSnapshot | undefined): boolean {
  return Boolean(
    snapshot &&
    ((!snapshot.loading && !snapshot.error) ||
      snapshot.tree.snapshotVersion !== undefined ||
      snapshot.tree.projects.length > 0 ||
      snapshot.tree.tasks.length > 0),
  );
}

/** 文件身份与任务 ID 共同定位行；项目改名和移动不改变执行地址。 */
export function projectTaskKey(
  task: Pick<ProjectTask, "workspacePath" | "workspaceIdentity" | "taskId">,
): string {
  return JSON.stringify([task.workspaceIdentity?.trim() || task.workspacePath, task.taskId]);
}
export { resolveProjectDraftScope } from "@/lib/composerScope.js";
export type UnreadAtBaseline = Map<string, Map<string, number>>;

function isTaskUnreadSinceBaseline(
  sourceKey: string,
  task: ProjectTask,
  baseline: UnreadAtBaseline,
): boolean {
  if (task.unreadAt == null) return false;
  const hostBaseline = baseline.get(sourceKey);
  if (!hostBaseline) return false;
  const baselineAt = hostBaseline.get(projectTaskKey(task));
  return baselineAt === undefined || baselineAt !== task.unreadAt;
}

/**
 * 首次成功读取某来源时记录其全量任务（含已归档）未读基线，避免历史未读在启动或延迟上线时点亮角标；
 * 已建基线的来源在任务已读清除 unreadAt 后从基线移出，使同一任务后续再次完成可重新点亮角标。
 */
export function mergeBaselineForHosts(
  snapshots: readonly ProjectSourceSnapshot[],
  baseline: UnreadAtBaseline,
): void {
  for (const snapshot of snapshots) {
    if (!snapshot.online || snapshot.loading || snapshot.error) continue;
    const existing = baseline.get(snapshot.source.key);
    if (!existing) {
      const hostBaseline = new Map<string, number>();
      for (const task of snapshot.tree.tasks) {
        if (task.unreadAt == null) continue;
        const key = projectTaskKey(task);
        if (!hostBaseline.has(key)) hostBaseline.set(key, task.unreadAt);
      }
      baseline.set(snapshot.source.key, hostBaseline);
      continue;
    }
    for (const task of snapshot.tree.tasks) {
      if (task.unreadAt == null) existing.delete(projectTaskKey(task));
    }
  }
}

export function countUnreadTasksSinceBaseline(
  snapshots: readonly ProjectSourceSnapshot[],
  baseline: UnreadAtBaseline,
): number {
  return selectProjectUnreadTasks(snapshots).filter(({ snapshot, task }) =>
    isTaskUnreadSinceBaseline(snapshot.source.key, task, baseline),
  ).length;
}

/** 与官方活动项目及置顶区的可见规则一致；本地未归类任务也有独立可见区。 */
export function countProjectUnread(snapshots: readonly ProjectSourceSnapshot[]): number {
  return selectProjectUnreadTasks(snapshots).length;
}
/** 完整 Host 投影只发布仍连接的来源；任务身份保留 cwd fallback，不能只按 taskId 合并。 */
export function projectUnreadProjection(
  snapshots: readonly ProjectSourceSnapshot[],
  baseline?: UnreadAtBaseline,
): WindowUnreadProjection {
  const unreadBySource = new Map<string, string[]>();
  for (const { snapshot, task } of selectProjectUnreadTasks(snapshots)) {
    if (!snapshot.online || snapshot.tree.snapshotVersion === undefined) continue;
    if (baseline && !isTaskUnreadSinceBaseline(snapshot.source.key, task, baseline)) continue;
    const keys = unreadBySource.get(snapshot.source.key) ?? [];
    keys.push(projectTaskKey(task));
    unreadBySource.set(snapshot.source.key, keys);
  }
  return {
    sources: snapshots
      .filter((snapshot) => snapshot.online && snapshot.tree.snapshotVersion !== undefined)
      .map((snapshot) => ({
        sourceKey: snapshot.source.key,
        snapshotVersion: snapshot.tree.snapshotVersion!,
        taskKeys: unreadBySource.get(snapshot.source.key) ?? [],
      })),
  };
}

/** 筛选后台读取期间从非归档变为归档的任务，跳过读取途中已被用户显式打开的任务防覆盖。 */
export function collectAutoArchivedTasksToClean(
  previous: ProjectTree | undefined,
  next: ProjectTree,
  navigatedDuringRead: ReadonlySet<string>,
): ProjectTask[] {
  if (!previous) return [];
  const taskKey = (task: ProjectTask) =>
    JSON.stringify([
      task.hostId,
      task.workspaceIdentity?.trim() || task.workspacePath,
      task.taskId,
    ]);
  const before = new Map(previous.tasks.map((task) => [taskKey(task), task]));
  const result: ProjectTask[] = [];
  for (const task of next.tasks) {
    if (!task.archived || before.get(taskKey(task))?.archived !== false) continue;
    const navigatedKey = JSON.stringify([
      task.workspaceIdentity?.trim() || task.workspacePath,
      task.taskId,
    ]);
    if (navigatedDuringRead.has(navigatedKey)) {
      logger.info("[project-sidebar] 读取期间已打开该任务，跳过归档清理", {
        taskId: task.taskId,
        workspacePath: task.workspacePath,
        workspaceIdentity: task.workspaceIdentity,
      });
      continue;
    }
    result.push(task);
  }
  return result;
}

/** 在后台读取目录树期间记录用户显式导航过的任务，防止过期快照把刚打开的任务误当作新归档清理。 */
export async function readTreeWithNavigationGuard(
  readTree: () => Promise<ProjectTree>,
): Promise<{ tree: ProjectTree; navigatedDuringRead: Set<string> }> {
  const navigatedDuringRead = new Set<string>();
  const navigation = onTaskNavigationCommitted((target) =>
    navigatedDuringRead.add(
      JSON.stringify([target.workspaceIdentity?.trim() || target.workspacePath, target.taskId]),
    ),
  );
  try {
    return { tree: await readTree(), navigatedDuringRead };
  } finally {
    navigation.dispose();
  }
}

export function cleanAutoArchivedTasks(
  previous: ProjectTree | undefined,
  next: ProjectTree,
  navigatedDuringRead: ReadonlySet<string>,
): void {
  const removeTaskState = useTCodeSessionStore.getState().removeTaskState;
  for (const archived of collectAutoArchivedTasksToClean(previous, next, navigatedDuringRead)) {
    removeTaskState(archived.workspacePath, archived.taskId, archived.workspaceIdentity);
  }
}

export function readNavigationStamp(tabs: {
  getState(): {
    activeTabId: string | null;
    activeWorkspacePath?: string | null;
    activeWorkspaceIdentity?: string | null;
  };
}): string {
  const state = tabs.getState();
  const workspace = useTCodeSessionStore
    .getState()
    .getWorkspaceState(state.activeWorkspacePath ?? "", state.activeWorkspaceIdentity ?? undefined);
  return JSON.stringify([
    state.activeTabId,
    state.activeWorkspaceIdentity || state.activeWorkspacePath,
    workspace.activeTaskId,
    workspace.draftProjectId,
  ]);
}
export interface ArchiveProjectGroup {
  key: string;
  snapshot: ProjectSourceSnapshot;
  project?: VirtualProject;
  tasks: ProjectTask[];
}
/** NULL、已删除项目及丢失容器各自保留原项目 ID，不按 cwd 重新分组。 */
export function selectArchiveProjectGroups(
  snapshots: readonly ProjectSourceSnapshot[],
): ArchiveProjectGroup[] {
  return snapshots.flatMap((snapshot) => {
    const byProject = new Map<string | null, ProjectTask[]>();
    for (const task of snapshot.tree.tasks) {
      if (!task.archived) continue;
      const group = byProject.get(task.projectId) ?? [];
      group.push(task);
      byProject.set(task.projectId, group);
    }
    return [...byProject].map(([projectId, tasks]) => ({
      key: JSON.stringify([snapshot.source.key, projectId]),
      snapshot,
      project: snapshot.tree.projects.find((item) => item.id === projectId),
      tasks,
    }));
  });
}
