import type { DatabaseSync } from "node:sqlite";
import { resolveWorkspaceKey } from "@tcode/shared";
import type { ProjectDirectories, ProjectRepositoryContract, VirtualProject } from "./contract.js";

/**
 * 外层项目仓库持有同步写事务；同一 command 的预留优先于后续项目编辑。
 * 未预留的新任务只使用项目当前主目录和附加目录，不能信任较早 UI 提供的目录快照。
 */
export function reserveProjectTask(
  options: {
    db: DatabaseSync;
    remoteSingleRoot: boolean;
    readTask(): Record<string, unknown> | undefined;
    readProject(id: string): VirtualProject;
    resolve(): ProjectDirectories;
    reconcile(): void;
  },
  input: Parameters<ProjectRepositoryContract["reserveCreatedTask"]>[0],
): ProjectDirectories {
  const key = resolveWorkspaceKey(input.task);
  const row = options.readTask();
  const prior = options.db
    .prepare("SELECT 1 FROM project_task_admissions WHERE workspace_key=? AND task_id=?")
    .get(key, input.task.taskId);
  if (row?.project_ownership_decided === 1 || prior) return options.resolve();
  const project = input.projectId ? options.readProject(input.projectId) : null;
  if (
    project &&
    (project.deleted ||
      project.roots.find((root) => root.isPrimary)?.rootPath !== input.task.workspacePath)
  )
    throw new Error("project.primary-root-changed");
  const directories = project
    ? project.roots.map((root) => root.rootPath).filter((path) => path !== input.task.workspacePath)
    : input.additionalDirectories;
  if (
    options.remoteSingleRoot &&
    ((project && project.roots.length !== 1) ||
      (directories?.length ?? 0) > 0 ||
      (input.additionalDirectories?.length ?? 0) > 0)
  )
    throw new Error("project.remote-single-root-required");
  options.db
    .prepare(
      "INSERT INTO project_task_admissions(workspace_key,workspace_path,task_id,project_id,execution_directories) VALUES(?,?,?,?,?)",
    )
    .run(
      key,
      input.task.workspacePath,
      input.task.taskId,
      input.projectId,
      JSON.stringify(directories ?? []),
    );
  if (row) options.reconcile();
  return options.resolve();
}
