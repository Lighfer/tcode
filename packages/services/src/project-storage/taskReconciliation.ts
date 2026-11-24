import type { DatabaseSync } from "node:sqlite";
import { isRemoteWorkspaceIdentity, resolveWorkspaceKey } from "@tcode/shared";
import type { ProjectTaskRef } from "./contract.js";
import { readInheritedWorktreePlacement } from "./worktreePlacement.js";

/**
 * 在项目仓库已经持有的同步写事务内决定初次归属；任务事实仍由原索引写入。
 * 首发预留优先，fork 其次继承父快照，只有没有显式来源的旧任务才按唯一目录迁移。
 */
export function reconcileProjectTask(
  options: {
    db: DatabaseSync;
    remoteSingleRoot: boolean;
    readTask(task: ProjectTaskRef): Record<string, unknown> | undefined;
    reconcileParent(task: ProjectTaskRef, ancestors: Set<string>): void;
  },
  task: ProjectTaskRef,
  ancestors: Set<string>,
): void {
  const row = options.readTask(task);
  if (!row || row.project_ownership_decided === 1) return;
  const key = resolveWorkspaceKey(task);
  const lineageKey = JSON.stringify([key, task.taskId]);
  if (ancestors.has(lineageKey) || ancestors.size >= 256)
    throw new Error("project.session-lineage-invalid");
  const lineage = new Set(ancestors).add(lineageKey);
  const reservation = options.db
    .prepare("SELECT * FROM project_task_admissions WHERE workspace_key=? AND task_id=?")
    .get(key, task.taskId);
  const parentId =
    typeof row.forked_from_task_id === "string"
      ? row.forked_from_task_id
      : typeof reservation?.forked_from_task_id === "string"
        ? reservation.forked_from_task_id
        : null;
  const parentTask = parentId ? { ...task, taskId: parentId } : null;
  if (!reservation && parentTask && options.readTask(parentTask)?.project_ownership_decided === 0)
    options.reconcileParent(parentTask, lineage);
  const parent = !reservation && parentTask ? options.readTask(parentTask) : undefined;
  const parentPlacement =
    !reservation?.worktree_root && parentId
      ? readInheritedWorktreePlacement(options.db, key, parentId)
      : null;
  const matches =
    parentId || (!options.remoteSingleRoot && isRemoteWorkspaceIdentity(key))
      ? []
      : options.db
          .prepare(
            "SELECT p.project_id FROM projects p JOIN project_roots r USING(project_id) WHERE p.deleted=0 AND r.root_path=? LIMIT 2",
          )
          .all(String(row.workspace_path));
  const projectId = reservation
    ? (reservation.project_id ?? null)
    : parent
      ? (parent.project_id ?? null)
      : matches.length === 1
        ? String(matches[0]!.project_id)
        : null;
  const rootPath =
    typeof reservation?.cwd === "string"
      ? reservation.cwd
      : (parentPlacement?.rootPath ??
        (typeof row.root_path === "string" ? row.root_path : String(row.workspace_path)));
  const worktreeRoot =
    typeof reservation?.worktree_root === "string"
      ? reservation.worktree_root
      : (parentPlacement?.worktreeRoot ??
        (typeof row.worktree_root === "string" ? row.worktree_root : null));
  const executionDirectories =
    (reservation?.execution_directories as string | undefined) ??
    parentPlacement?.executionDirectories ??
    (parent?.execution_directories as string | undefined) ??
    "[]";
  options.db
    .prepare(
      "UPDATE tasks SET project_id=?,project_ownership_decided=1,execution_directories=?,root_path=?,worktree_root=?,forked_from_task_id=coalesce(forked_from_task_id,?) WHERE workspace_key=? AND task_id=? AND project_ownership_decided=0",
    )
    .run(
      projectId as string | null,
      executionDirectories,
      rootPath,
      worktreeRoot,
      parentId,
      key,
      task.taskId,
    );
}
