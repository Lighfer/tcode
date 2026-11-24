import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { resolveWorkspaceKey } from "@tcode/shared";
import type {
  ProjectDirectories,
  ProjectRepositoryContract,
  ProjectTaskRef,
  VirtualProject,
} from "./contract.js";
import { readInheritedWorktreePlacement, resolveWorktreePlacement } from "./worktreePlacement.js";

function taskExistsOrReserved(db: DatabaseSync, key: string, taskId: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM tasks WHERE workspace_key=? AND task_id=?").get(key, taskId) ||
    db
      .prepare("SELECT 1 FROM project_task_admissions WHERE workspace_key=? AND task_id=?")
      .get(key, taskId),
  );
}

/**
 * 外层项目仓库持有同步写事务；同一 command 的预留优先于后续项目编辑。
 * 未预留的新任务只使用项目当前主目录和附加目录，不能信任较早 UI 提供的目录快照。
 */
export function reserveProjectTask(
  options: {
    db: DatabaseSync;
    remoteSingleRoot: boolean;
    readTask(task: ProjectTaskRef): Record<string, unknown> | undefined;
    readProject(id: string): VirtualProject;
    resolve(task: ProjectTaskRef): ProjectDirectories;
    reconcile(task: ProjectTaskRef): void;
  },
  input: Parameters<ProjectRepositoryContract["reserveCreatedTask"]>[0],
): ProjectDirectories & { taskId: string } {
  const key = resolveWorkspaceKey(input.task);
  if ("parentTaskId" in input) {
    const parentRef: ProjectTaskRef = { ...input.task, taskId: input.parentTaskId };
    if (!taskExistsOrReserved(options.db, key, input.parentTaskId)) {
      throw new Error(`Fork parent ownership is unavailable: ${input.parentTaskId}`);
    }
    const parentDirs = options.resolve(parentRef);
    if (parentDirs.workspacePath !== input.task.workspacePath) {
      throw new Error("project.cwd-not-in-roots");
    }
    const inherited = readInheritedWorktreePlacement(options.db, key, input.parentTaskId);
    const existing = options.readTask(input.task);
    const prior = options.db
      .prepare("SELECT 1 FROM project_task_admissions WHERE workspace_key=? AND task_id=?")
      .get(key, input.task.taskId);
    if (!existing && !prior) {
      options.db
        .prepare(
          "INSERT INTO project_task_admissions(workspace_key,workspace_path,workspace_identity,task_id,project_id,execution_directories,cwd,worktree_root,forked_from_task_id) VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .run(
          key,
          input.task.workspacePath,
          input.task.workspaceIdentity ?? null,
          input.task.taskId,
          parentDirs.projectId,
          inherited?.executionDirectories ?? JSON.stringify(parentDirs.additionalDirectories),
          inherited?.rootPath ?? null,
          inherited?.worktreeRoot ?? null,
          input.parentTaskId,
        );
    }
    if (existing) options.reconcile(input.task);
    return { ...options.resolve(input.task), taskId: input.task.taskId };
  }

  let taskId = input.task.taskId?.trim() || "";
  if (input.creationCommand) {
    const receipt = options.db
      .prepare(
        "SELECT session_id FROM session_creation_commands WHERE workspace_key=? AND client_id=? AND command_id=?",
      )
      .get(key, input.creationCommand.clientId, input.creationCommand.commandId) as
      | { session_id?: unknown }
      | undefined;
    if (typeof receipt?.session_id === "string") {
      if (!taskExistsOrReserved(options.db, key, receipt.session_id)) {
        throw new Error("project.creation-task-missing");
      }
      taskId = receipt.session_id;
    } else {
      taskId = taskId || `sess_${randomUUID()}`;
    }
  } else {
    taskId = taskId || `sess_${randomUUID()}`;
  }
  const task: ProjectTaskRef = { ...input.task, taskId };
  const row = options.readTask(task);
  const prior = options.db
    .prepare("SELECT 1 FROM project_task_admissions WHERE workspace_key=? AND task_id=?")
    .get(key, task.taskId);
  if (row?.project_ownership_decided === 1 || prior) {
    if (input.creationCommand) {
      options.db
        .prepare(
          "INSERT OR IGNORE INTO session_creation_commands(workspace_key,client_id,command_id,session_id) VALUES(?,?,?,?)",
        )
        .run(key, input.creationCommand.clientId, input.creationCommand.commandId, task.taskId);
    }
    return { ...options.resolve(task), taskId: task.taskId };
  }

  const placement = resolveWorktreePlacement({
    task,
    projectId: input.projectId,
    cwd: input.cwd,
    worktreeRoot: input.worktreeRoot,
  });
  const inherited =
    !placement && input.forkedFromTaskId
      ? readInheritedWorktreePlacement(options.db, key, input.forkedFromTaskId)
      : null;
  const project = input.projectId ? options.readProject(input.projectId) : null;
  if (
    !input.forkedFromTaskId &&
    project &&
    (project.deleted ||
      project.roots.find((root) => root.isPrimary)?.rootPath !== task.workspacePath)
  ) {
    throw new Error("project.primary-root-changed");
  }
  const directories = placement
    ? (input.additionalDirectories ?? [])
    : inherited
      ? input.additionalDirectories !== undefined
        ? input.additionalDirectories
        : inherited.executionDirectories
          ? (JSON.parse(inherited.executionDirectories) as string[])
          : []
      : project
        ? project.roots.map((root) => root.rootPath).filter((path) => path !== task.workspacePath)
        : input.additionalDirectories;
  if (
    options.remoteSingleRoot &&
    ((project && project.roots.length !== 1) ||
      (directories?.length ?? 0) > 0 ||
      (input.additionalDirectories?.length ?? 0) > 0)
  ) {
    throw new Error("project.remote-single-root-required");
  }
  options.db
    .prepare(
      "INSERT INTO project_task_admissions(workspace_key,workspace_path,workspace_identity,task_id,project_id,execution_directories,cwd,worktree_root,forked_from_task_id) VALUES(?,?,?,?,?,?,?,?,?)",
    )
    .run(
      key,
      task.workspacePath,
      task.workspaceIdentity ?? null,
      task.taskId,
      input.projectId,
      JSON.stringify(directories ?? []),
      placement?.cwd ?? inherited?.rootPath ?? null,
      placement?.worktreeRoot ?? inherited?.worktreeRoot ?? null,
      input.forkedFromTaskId ?? null,
    );
  if (input.creationCommand) {
    options.db
      .prepare(
        "INSERT OR IGNORE INTO session_creation_commands(workspace_key,client_id,command_id,session_id) VALUES(?,?,?,?)",
      )
      .run(key, input.creationCommand.clientId, input.creationCommand.commandId, task.taskId);
  }
  if (row) options.reconcile(task);
  return { ...options.resolve(task), taskId: task.taskId };
}
