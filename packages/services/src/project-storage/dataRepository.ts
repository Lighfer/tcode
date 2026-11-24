import type { DatabaseSync } from "node:sqlite";
import { resolveWorkspaceKey } from "@tcode/shared";
import type { ProjectTaskRef } from "./contract.js";
import type { ProjectDataRepositoryContract } from "./data-contract.js";

/**
 * 持库Host的永久清理行适配，复用现有索引连接和事务，不拥有文件或CLI运行态。
 * 本机索引保留的远端投影不能作为本机可删除会话；远端持库服务本身也不开放此命令。
 */
export function createProjectDataRepository(
  db: DatabaseSync,
  remoteSingleRoot = false,
): ProjectDataRepositoryContract {
  const localRow = (row: Record<string, unknown>) =>
    remoteSingleRoot || !String(row.workspace_identity ?? "").trim();
  const hasTable = (name: string) =>
    Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const hasProjectColumn = (table: string) =>
    hasTable(table) &&
    db
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .some((column) => column.name === "project_id");
  const transaction = <T>(operation: () => T): T => {
    if (db.isTransaction) return operation();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  };
  const ownsTask = (task: ProjectTaskRef) => {
    const row = db
      .prepare("SELECT workspace_identity FROM tasks WHERE workspace_key=? AND task_id=?")
      .get(resolveWorkspaceKey(task), task.taskId);
    return Boolean(row && localRow(row));
  };
  return {
    readProjectTaskRefs(id) {
      return db
        .prepare(
          "SELECT workspace_path,workspace_identity,task_id,root_path FROM tasks WHERE project_id=? ORDER BY task_id",
        )
        .all(id)
        .filter(localRow)
        .map((row) => ({
          taskId: String(row.task_id),
          workspacePath: String(row.workspace_path),
          cwd: String(row.root_path ?? row.workspace_path),
          ...(row.workspace_identity ? { workspaceIdentity: String(row.workspace_identity) } : {}),
        }));
    },
    readTaskDirectories() {
      return db
        .prepare(
          "SELECT DISTINCT project_id,coalesce(root_path,workspace_path) AS cwd,workspace_identity FROM tasks WHERE deleted=0",
        )
        .all()
        .filter(localRow)
        .map((row) => ({
          projectId: row.project_id == null ? null : String(row.project_id),
          cwd: String(row.cwd),
        }));
    },
    purgeTasks(tasks) {
      transaction(() => {
        for (const task of tasks) {
          if (!ownsTask(task)) continue;
          const key = resolveWorkspaceKey(task);
          // 本地项目首发预留也引用项目行；与任务事实同事务清理，不能留下FK或复活已清会话。
          for (const table of [
            "task_group_members",
            "task_group_admissions",
            "project_task_admissions",
          ]) {
            if (hasTable(table))
              db.prepare(`DELETE FROM ${table} WHERE workspace_key=? AND task_id=?`).run(
                key,
                task.taskId,
              );
          }
          db.prepare("DELETE FROM tasks WHERE workspace_key=? AND task_id=?").run(key, task.taskId);
        }
      });
    },
    markTasksDeleted(tasks) {
      transaction(() => {
        for (const task of tasks)
          if (ownsTask(task))
            db.prepare("UPDATE tasks SET deleted=1 WHERE workspace_key=? AND task_id=?").run(
              resolveWorkspaceKey(task),
              task.taskId,
            );
      });
    },
    purgeProjectIfUnreferenced(id) {
      return transaction(() => {
        const project = db
          .prepare("SELECT host_id,deleted FROM projects WHERE project_id=?")
          .get(id);
        if (!project || project.deleted !== 1 || project.host_id !== "local") return false;
        // 真实任务、尚未提交的首发预留与既有自动化仍引用时，保留可重试的软删除容器。
        for (const table of ["tasks", "project_task_admissions", "automations", "off_peak_tasks"]) {
          if (
            hasProjectColumn(table) &&
            db.prepare(`SELECT 1 FROM ${table} WHERE project_id=? LIMIT 1`).get(id)
          )
            return false;
        }
        db.prepare("DELETE FROM project_roots WHERE project_id=?").run(id);
        db.prepare("DELETE FROM projects WHERE project_id=?").run(id);
        return true;
      });
    },
  };
}
