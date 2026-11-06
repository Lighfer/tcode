import type { ProjectTask } from "@tcode/services";
import type { ProjectSourceSnapshot } from "./contract.js";

/** 只读未读行与其原Host快照；操作仍通过该快照的服务提交。 */
export interface ProjectUnreadTask {
  snapshot: ProjectSourceSnapshot;
  task: ProjectTask;
}

/** 筛选与角标共用可见性集合；不修改未读、置顶或项目归属事实。 */
export function selectProjectUnreadTasks(
  snapshots: readonly ProjectSourceSnapshot[],
): ProjectUnreadTask[] {
  const seen = new Set<string>();
  const rows: ProjectUnreadTask[] = [];
  for (const snapshot of snapshots) {
    const visibleProjects = new Set(
      snapshot.tree.projects.filter((project) => !project.deleted).map((project) => project.id),
    );
    for (const task of snapshot.tree.tasks) {
      if (
        task.archived ||
        !task.unreadAt ||
        !(task.pinned || !task.projectId || visibleProjects.has(task.projectId))
      )
        continue;
      const key = JSON.stringify([
        snapshot.source.key,
        task.workspaceIdentity?.trim() || task.workspacePath,
        task.taskId,
      ]);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ snapshot, task });
    }
  }
  return rows;
}
