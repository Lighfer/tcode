import type { DatabaseSync } from "node:sqlite";
import { isAbsolute, normalize } from "node:path";
import type { ProjectRepositoryContract } from "./contract.js";

/**
 * 只迁移控制端已保留的远端项目；事务由项目仓库持有。
 * 新版创建预留即使归属为空也代表显式决定，不能被旧数据迁移重新按目录归类。
 */
export function migrateRetainedRemoteProjects(
  db: DatabaseSync,
  roots: readonly string[],
  repository: Pick<ProjectRepositoryContract, "readTree" | "saveProject">,
  reconcile: () => void,
): void {
  const paths = [
    ...new Set(
      roots.map((path) => {
        if (!isAbsolute(path)) throw new Error("project.absolute-path-required");
        return normalize(path);
      }),
    ),
  ];
  if (
    !paths.length ||
    db.prepare("SELECT 1 FROM project_migration_state WHERE key=?").get("remote_retained_roots_v1")
  )
    return;
  const existing = repository.readTree({ includeDeleted: true, includeTasks: false }).projects;
  for (const path of [...paths].reverse()) {
    // 软删除项目仍占有迁移身份，重连不能把它恢复成一个新的活动项目。
    if (!existing.some((project) => project.roots.some((root) => root.rootPath === path)))
      repository.saveProject({ roots: [path], primaryRoot: path });
    db.prepare(`UPDATE tasks SET project_ownership_decided=0
      WHERE workspace_path=? AND project_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM project_task_admissions a
        WHERE a.workspace_key=tasks.workspace_key AND a.task_id=tasks.task_id)`).run(path);
  }
  reconcile();
  db.prepare("INSERT INTO project_migration_state(key,value) VALUES(?,?)").run(
    "remote_retained_roots_v1",
    "1",
  );
}
