import { isAbsolute, relative } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { isRemoteWorkspaceIdentity, resolveWorkspaceKey } from "@tcode/shared";
import type {
  ProjectDirectories,
  ProjectRepositoryContract,
  ProjectTaskRef,
  VirtualProject,
} from "./contract.js";
import { readProjectName } from "./projectName.js";

/** 父任务运行在受管 worktree 中时，同目录 fork 子任务行要继承的位置。 */
export interface InheritedWorktreePlacement {
  rootPath: string;
  worktreeRoot: string;
  executionDirectories: string | null;
}

/**
 * worktree 任务的放置：workspace 是项目，cwd 位于受管 worktree 内。
 * 本地与远端 workspaceIdentity 使用同一规则：必须有项目归属、cwd 在 worktree 根内；
 * 远程身份不表示路径在控制端本地执行，路径仍是该设备文件系统内的绝对路径。
 */
export function resolveWorktreePlacement(input: {
  task: { workspaceIdentity?: string };
  projectId: string | null;
  cwd?: string;
  worktreeRoot?: string;
}): { cwd: string; worktreeRoot: string } | null {
  if (input.cwd === undefined && input.worktreeRoot === undefined) return null;
  if (!input.cwd || !input.worktreeRoot) throw new Error("project.worktree-placement-incomplete");
  if (!input.projectId) throw new Error("project.worktree-requires-project");
  const relativeCwd = relative(input.worktreeRoot, input.cwd);
  if (relativeCwd.startsWith("..") || isAbsolute(relativeCwd)) {
    throw new Error("project.worktree-cwd-outside-root");
  }
  return { cwd: input.cwd, worktreeRoot: input.worktreeRoot };
}

/**
 * 同目录 fork 子任务的 cwd 唯一来自父行（已落库任务行或未提交的首发预留）。
 * 父任务不在受管 worktree 中时返回 null，沿用普通规则。
 */
export function readInheritedWorktreePlacement(
  db: DatabaseSync,
  workspaceKey: string,
  taskId: string,
): InheritedWorktreePlacement | null {
  const row = db
    .prepare(
      "SELECT root_path, workspace_path, worktree_root, execution_directories FROM tasks WHERE workspace_key=? AND task_id=?",
    )
    .get(workspaceKey, taskId) as
    | {
        root_path: string | null;
        workspace_path: string;
        worktree_root: string | null;
        execution_directories: string | null;
      }
    | undefined;
  if (row && typeof row.worktree_root === "string") {
    return {
      rootPath: String(row.root_path ?? row.workspace_path),
      worktreeRoot: row.worktree_root,
      executionDirectories: row.execution_directories,
    };
  }
  const admission = db
    .prepare(
      "SELECT cwd, workspace_path, worktree_root, execution_directories FROM project_task_admissions WHERE workspace_key=? AND task_id=?",
    )
    .get(workspaceKey, taskId) as
    | {
        cwd: string | null;
        workspace_path: string;
        worktree_root: string | null;
        execution_directories: string | null;
      }
    | undefined;
  if (!admission || typeof admission.worktree_root !== "string") return null;
  return {
    rootPath: String(admission.cwd ?? admission.workspace_path),
    worktreeRoot: admission.worktree_root,
    executionDirectories: admission.execution_directories,
  };
}

/**
 * 只读按创建命令查回执，不带 workspace：App 控制重试时项目主目录可能已变，
 * 回执及其预留/任务行是重试的唯一事实源；指向的任务已清除时报 creation-task-missing。
 */
export function findCreationReceipts(
  db: DatabaseSync,
  creationCommand: { clientId: string; commandId: string },
  resolveDirectories: (task: ProjectTaskRef) => ProjectDirectories,
): Array<{ sessionId: string; directories: ProjectDirectories }> {
  return db
    .prepare(
      `SELECT
         c.session_id,
         COALESCE(t.workspace_path, a.workspace_path) AS workspace_path,
         COALESCE(t.workspace_identity, a.workspace_identity) AS workspace_identity
       FROM session_creation_commands c
       LEFT JOIN tasks t ON t.workspace_key = c.workspace_key AND t.task_id = c.session_id
       LEFT JOIN project_task_admissions a ON a.workspace_key = c.workspace_key AND a.task_id = c.session_id
       WHERE c.client_id = ? AND c.command_id = ?`,
    )
    .all(creationCommand.clientId, creationCommand.commandId)
    .map((row) => {
      if (typeof row.workspace_path !== "string") {
        throw new Error("project.creation-task-missing");
      }
      const task: ProjectTaskRef = {
        workspacePath: row.workspace_path,
        ...(typeof row.workspace_identity === "string"
          ? { workspaceIdentity: row.workspace_identity }
          : {}),
        taskId: String(row.session_id),
      };
      return {
        sessionId: task.taskId,
        directories: resolveDirectories(task),
      };
    });
}

export function readTaskCwd(db: DatabaseSync, task: ProjectTaskRef): string | null {
  const key = resolveWorkspaceKey(task);
  const row = db
    .prepare("SELECT root_path, workspace_path FROM tasks WHERE workspace_key=? AND task_id=?")
    .get(key, task.taskId) as { root_path?: unknown; workspace_path?: unknown } | undefined;
  if (row) return String(row.root_path ?? row.workspace_path);
  const admission = db
    .prepare(
      "SELECT cwd, workspace_path FROM project_task_admissions WHERE workspace_key=? AND task_id=?",
    )
    .get(key, task.taskId) as { cwd?: unknown; workspace_path?: unknown } | undefined;
  return admission ? String(admission.cwd ?? admission.workspace_path) : null;
}

export function releaseReservedTask(
  db: DatabaseSync,
  task: ProjectTaskRef,
): "released" | "absent" | "kept" {
  const key = resolveWorkspaceKey(task);
  const row = db
    .prepare("SELECT 1 FROM tasks WHERE workspace_key=? AND task_id=?")
    .get(key, task.taskId);
  if (row) return "kept";
  const adm = db
    .prepare("DELETE FROM project_task_admissions WHERE workspace_key=? AND task_id=?")
    .run(key, task.taskId);
  // 创建回执随预留一起撤销，避免回执指向不存在的行，让同一命令后续报 creation-task-missing。
  db.prepare("DELETE FROM session_creation_commands WHERE workspace_key=? AND session_id=?").run(
    key,
    task.taskId,
  );
  return adm.changes > 0 ? "released" : "absent";
}

export function listTasksByWorktree(
  db: DatabaseSync,
  remoteSingleRoot: boolean,
  worktreeRoot: string,
): ReturnType<ProjectRepositoryContract["listTasksByWorktree"]> {
  const isLocalVisible = (identity: unknown) => remoteSingleRoot || !String(identity ?? "").trim();
  const rows = db
    .prepare(
      "SELECT task_id, workspace_path, workspace_identity, project_id, title, archived, created_at FROM tasks WHERE worktree_root=? AND deleted=0 ORDER BY created_at, task_id",
    )
    .all(worktreeRoot)
    .filter((row) => isLocalVisible(row.workspace_identity));
  const seenKeys = new Set(
    rows.map(
      (row) =>
        `${resolveWorkspaceKey({
          workspacePath: String(row.workspace_path),
          ...(typeof row.workspace_identity === "string"
            ? { workspaceIdentity: row.workspace_identity }
            : {}),
        })}\0${String(row.task_id)}`,
    ),
  );
  // 包含尚无 CLI 事实的预留行，删除检查必须把正在创建的 worktree 任务也算作"使用中"。
  const reserved = db
    .prepare(
      "SELECT workspace_key, workspace_path, workspace_identity, task_id, project_id FROM project_task_admissions a WHERE a.worktree_root=? AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.workspace_key=a.workspace_key AND t.task_id=a.task_id)",
    )
    .all(worktreeRoot)
    .filter((row) => isLocalVisible(row.workspace_identity));
  const items = rows.map((row) => ({
    taskId: String(row.task_id),
    workspacePath: String(row.workspace_path),
    ...(typeof row.workspace_identity === "string"
      ? { workspaceIdentity: row.workspace_identity }
      : {}),
    projectId: typeof row.project_id === "string" ? row.project_id : null,
    title: String(row.title ?? ""),
    archived: Number(row.archived) === 1,
    createdAt: Number(row.created_at ?? 0),
  }));
  for (const row of reserved) {
    const dedup = `${String(row.workspace_key)}\0${String(row.task_id)}`;
    if (seenKeys.has(dedup)) continue;
    items.push({
      taskId: String(row.task_id),
      workspacePath: String(row.workspace_path),
      ...(typeof row.workspace_identity === "string"
        ? { workspaceIdentity: row.workspace_identity }
        : {}),
      projectId: typeof row.project_id === "string" ? row.project_id : null,
      title: "",
      archived: false,
      createdAt: 0,
    });
  }
  return items;
}

export function resolveTaskSessionDirectories(
  db: DatabaseSync,
  task: ProjectTaskRef,
  row: Record<string, unknown> | undefined,
): ProjectDirectories {
  const reservation = db
    .prepare("SELECT * FROM project_task_admissions WHERE workspace_key=? AND task_id=?")
    .get(resolveWorkspaceKey(task), task.taskId);
  const owner = row ?? reservation;
  const workspacePath = owner?.workspace_path ? String(owner.workspace_path) : task.workspacePath;
  const cwd = row
    ? String(row.root_path ?? row.workspace_path)
    : reservation?.cwd
      ? String(reservation.cwd)
      : workspacePath;
  const projectId = owner?.project_id ? String(owner.project_id) : null;
  const additional = owner?.execution_directories
    ? (JSON.parse(String(owner.execution_directories)) as string[])
    : // 兼容旧客户端后来写入的单目录行；项目移动或目录编辑不改变任务的执行快照。
      [];
  return {
    workspacePath,
    ...(workspacePath !== cwd ? { cwd } : {}),
    ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
    projectId,
    projectName: projectId ? readProjectName(db, projectId) : null,
    ...(reservation
      ? { creationProjectId: reservation.project_id ? String(reservation.project_id) : null }
      : {}),
    additionalDirectories: additional,
  };
}

export function moveProjectTask(
  options: {
    db: DatabaseSync;
    remoteSingleRoot: boolean;
    row(task: ProjectTaskRef): Record<string, unknown> | undefined;
    requireProject(id: string): VirtualProject;
    saveRoots(id: string, roots: string[]): void;
  },
  input: { task: ProjectTaskRef; projectId: string; addMissingRoot?: boolean },
): void {
  const row = options.row(input.task);
  if (!row || row.deleted === 1) throw new Error("project.task-not-found");
  // worktree 任务的 cwd 在受管根目录下，移动会把 worktree 路径变成别的项目的 root。
  if (typeof row.worktree_root === "string") throw new Error("project.worktree-task-immovable");
  const project = options.requireProject(input.projectId);
  if (project.deleted) throw new Error("project.not-found");
  if (!options.remoteSingleRoot && isRemoteWorkspaceIdentity(resolveWorkspaceKey(input.task))) {
    throw new Error("project.cross-host-move");
  }
  if (!project.roots.some((root) => root.rootPath === row.workspace_path)) {
    if (!input.addMissingRoot) throw new Error("project.root-not-in-project");
    if (options.remoteSingleRoot) throw new Error("project.remote-single-root-required");
    options.saveRoots(project.id, [
      ...project.roots.map((root) => root.rootPath),
      String(row.workspace_path),
    ]);
  }
  options.db
    .prepare(
      "UPDATE tasks SET project_id=?,project_ownership_decided=1 WHERE workspace_key=? AND task_id=?",
    )
    .run(project.id, resolveWorkspaceKey(input.task), input.task.taskId);
}
