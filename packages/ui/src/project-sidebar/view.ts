import type { ProjectTask, VirtualProject } from "@tcode/services";
import { getRemoteWorkspaceHostIdentity, type WindowUnreadProjection } from "@tcode/shared";
import type { ProjectSourceSnapshot } from "./contract.js";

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
/** 与官方活动项目及置顶区的可见规则一致；本地未归类任务也有独立可见区。 */
export function countProjectUnread(snapshots: readonly ProjectSourceSnapshot[]): number {
  return new Set(
    snapshots.flatMap(({ source, tree }) =>
      tree.tasks
        .filter(
          (task) =>
            !task.archived &&
            task.unreadAt &&
            (task.pinned ||
              !task.projectId ||
              tree.projects.some((project) => project.id === task.projectId && !project.deleted)),
        )
        .map((task) => JSON.stringify([source.key, projectTaskKey(task)])),
    ),
  ).size;
}
/** 完整 Host 投影只发布仍连接的来源；任务身份保留 cwd fallback，不能只按 taskId 合并。 */
export function projectUnreadProjection(
  snapshots: readonly ProjectSourceSnapshot[],
): WindowUnreadProjection {
  return {
    sources: snapshots
      .filter((snapshot) => snapshot.online && snapshot.tree.snapshotVersion !== undefined)
      .map((snapshot) => ({
        sourceKey: snapshot.source.key,
        snapshotVersion: snapshot.tree.snapshotVersion!,
        taskKeys: snapshot.tree.tasks
          .filter(
            (task) =>
              !task.archived &&
              task.unreadAt &&
              (task.pinned ||
                !task.projectId ||
                snapshot.tree.projects.some(
                  (project) => project.id === task.projectId && !project.deleted,
                )),
          )
          .map(projectTaskKey),
      })),
  };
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
