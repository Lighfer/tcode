import { reserveProjectTask } from "./taskAdmission.js";
import { reconcileProjectTask } from "./taskReconciliation.js";
import { readProjectName } from "./projectName.js";
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { basename, isAbsolute, normalize } from "node:path";
import {
  resolveWorkspaceKey,
  TCODE_AGENT_PROVIDER,
  isRemoteWorkspaceIdentity,
} from "@tcode/shared";
import {
  rowToMeta,
  resolveRemoteTaskStorageRef,
  type TaskIndexRow,
} from "#src/session/contract.js";
import { migrateRetainedRemoteProjects } from "./retainedRemoteProjects.js";
import type {
  ProjectDirectories,
  ProjectRepositoryContract,
  ProjectTaskRef,
  ProjectTree,
  SaveProjectInput,
  VirtualProject,
} from "./contract.js";

/** 项目组织与任务事实共用索引库，只修改独立组织列。 */
export class ProjectRepository implements ProjectRepositoryContract {
  constructor(
    private readonly db: DatabaseSync,
    private readonly remoteSingleRoot = false,
  ) {}
  /** 所有组织修改在一个同步写事务完成，迁移的外层事务不被提前提交。 */
  private transaction<T>(operation: () => T): T {
    if (this.db.isTransaction) return operation();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }
  private projects(includeDeleted = false): VirtualProject[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM projects ${includeDeleted ? "" : "WHERE deleted=0"} ORDER BY position,created_at,project_id`,
      )
      .all();
    return rows.map((row) => ({
      id: String(row.project_id),
      hostId: "local",
      name: String(row.name),
      nameOverridden: row.name_overridden === 1,
      position: Number(row.position),
      pinned: row.pinned === 1,
      deleted: row.deleted === 1,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      roots: this.db
        .prepare(
          "SELECT root_path,position,is_primary FROM project_roots WHERE project_id=? ORDER BY position",
        )
        .all(String(row.project_id))
        .map((root) => ({
          rootPath: String(root.root_path),
          position: Number(root.position),
          isPrimary: root.is_primary === 1,
        })),
    }));
  }
  private requireProject(id: string): VirtualProject {
    const project = this.projects(true).find((item) => item.id === id);
    if (!project) throw new Error("project.not-found");
    return project;
  }
  /** 复用远端任务索引的精确解析，项目移动和恢复不能改变旧主键。 */
  private storageTaskRef(task: ProjectTaskRef): ProjectTaskRef {
    return this.remoteSingleRoot ? resolveRemoteTaskStorageRef(this.db, task) : task;
  }
  private row(task: ProjectTaskRef) {
    task = this.storageTaskRef(task);
    return this.db
      .prepare("SELECT * FROM tasks WHERE workspace_key=? AND task_id=?")
      .get(resolveWorkspaceKey(task), task.taskId);
  }
  private assertHost(hostId?: string) {
    if (hostId && hostId !== "local") throw new Error("project.host-mismatch");
  }
  /** 同步事务内一次性迁移；控制端不能用该入口改变本机项目。 */
  migrateRetainedProjects(roots: readonly string[]): void {
    if (!this.remoteSingleRoot) throw new Error("project.remote-migration-only");
    this.transaction(() =>
      migrateRetainedRemoteProjects(this.db, roots, this, () => this.reconcilePendingTasks()),
    );
  }
  /** 初次归属只判定一次；NULL 不代表以后允许按路径重新归位。 */
  reconcileTask(task: ProjectTaskRef, ancestors = new Set<string>()): void {
    this.transaction(() => {
      task = this.storageTaskRef(task);
      reconcileProjectTask(
        {
          db: this.db,
          remoteSingleRoot: this.remoteSingleRoot,
          readTask: (target) => this.row(target),
          reconcileParent: (target, lineage) => this.reconcileTask(target, lineage),
        },
        task,
        ancestors,
      );
    });
  }
  /** 首次迁移与旧客户端新增行沿同一判定，不改变已有组织状态。 */
  reconcilePendingTasks(): void {
    const tasks = this.db
      .prepare(
        "SELECT workspace_path,workspace_identity,task_id FROM tasks WHERE project_ownership_decided=0",
      )
      .all();
    this.transaction(() => {
      for (const row of tasks)
        this.reconcileTask({
          workspacePath: String(row.workspace_path),
          ...(row.workspace_identity ? { workspaceIdentity: String(row.workspace_identity) } : {}),
          taskId: String(row.task_id),
        });
    });
  }
  /** 树只投影当前执行后端，保留已删除项目引用用于归档和历史。 */
  readTree(
    options: {
      includeDeleted?: boolean;
      includeDeletedTasks?: boolean;
      includeTasks?: boolean;
    } = {},
  ): ProjectTree {
    const read = (): ProjectTree => ({
      // 版本和任务行在同一只读事务读取；所有写入连接共用数据库触发器推进版本。
      snapshotVersion: Number(
        this.db
          .prepare("SELECT value FROM project_migration_state WHERE key='projection_version'")
          .get()?.value ?? 0,
      ),
      projects: this.projects(options.includeDeleted),
      tasks:
        options.includeTasks === false
          ? []
          : this.db
              .prepare(
                "SELECT * FROM tasks WHERE deleted=0 AND provider=? ORDER BY updated_at DESC,task_id",
              )
              .all(TCODE_AGENT_PROVIDER)
              .filter(
                (row) => this.remoteSingleRoot || !String(row.workspace_identity ?? "").trim(),
              )
              .map((row) => ({
                ...rowToMeta(row as unknown as TaskIndexRow),
                projectId: row.project_id ? String(row.project_id) : null,
                hostId: "local",
                pinned: row.pinned === 1,
                archived: row.archived === 1,
              })),
      ...(options.includeDeletedTasks
        ? {
            deletedTasks: this.db
              .prepare(
                "SELECT workspace_path,workspace_identity,task_id FROM tasks WHERE deleted=1 AND provider=?",
              )
              .all(TCODE_AGENT_PROVIDER)
              .filter(
                (row) => this.remoteSingleRoot || !String(row.workspace_identity ?? "").trim(),
              )
              .map((row) => ({
                workspacePath: String(row.workspace_path),
                ...(row.workspace_identity
                  ? { workspaceIdentity: String(row.workspace_identity) }
                  : {}),
                taskId: String(row.task_id),
                hostId: "local",
              })),
          }
        : {}),
    });
    if (this.db.isTransaction) return read();
    this.db.exec("BEGIN");
    try {
      const result = read();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }
  /** 名称、主目录和 roots 同事务保存，已有任务 cwd 完全不动。 */
  saveProject(input: SaveProjectInput): VirtualProject {
    this.assertHost(input.hostId);
    return this.transaction(() => {
      if (input.id && input.restoreProjectId) throw new Error("project.ambiguous-save");
      const id = input.id ?? input.restoreProjectId ?? randomUUID();
      const existing = input.id || input.restoreProjectId ? this.requireProject(id) : null;
      if (existing?.deleted && !input.restoreProjectId) throw new Error("project.not-found");
      const paths =
        input.roots === undefined
          ? (existing?.roots.map((root) => root.rootPath) ?? [])
          : [
              ...new Set(
                input.roots.map((path) => {
                  if (!isAbsolute(path)) throw new Error("project.absolute-path-required");
                  return normalize(path);
                }),
              ),
            ];
      if (
        this.remoteSingleRoot &&
        (paths.length !== 1 ||
          (existing &&
            JSON.stringify(paths) !== JSON.stringify(existing.roots.map((root) => root.rootPath))))
      )
        throw new Error("project.remote-single-root-required");
      if (
        input.restoreProjectId &&
        JSON.stringify([...paths].sort()) !==
          JSON.stringify(existing!.roots.map((root) => root.rootPath).sort())
      )
        throw new Error("project.restore-roots-mismatch");
      if (input.reuseExistingRoot) {
        if (this.remoteSingleRoot || existing || paths.length !== 1)
          throw new Error("project.invalid-directory-open");
        // 查找与插入共用写事务，避免多窗口同时打开目录创建重复容器；命中时保留已有编辑与排序。
        const matches = this.db
          .prepare(
            "SELECT p.project_id FROM projects p JOIN project_roots r ON r.project_id=p.project_id WHERE p.host_id='local' AND p.deleted=0 AND r.root_path=? LIMIT 2",
          )
          .all(paths[0]!);
        // 同目录可属于多个明确创建的项目；打开目录不能替用户选定其中一个。
        if (matches.length > 1) throw new Error("project.ambiguous-existing-root");
        if (matches[0]) return this.requireProject(String(matches[0].project_id));
      }
      const primary =
        input.primaryRoot ??
        existing?.roots.find((root) => root.isPrimary && paths.includes(root.rootPath))?.rootPath ??
        paths[0];
      if (primary && !paths.includes(primary)) throw new Error("project.primary-root-missing");
      const requested =
        input.name?.trim() ??
        existing?.name ??
        input.defaultName?.trim() ??
        (primary ? basename(primary) : "新项目");
      const base = requested || "新项目";
      let name = base;
      for (
        let suffix = 2;
        this.db
          .prepare("SELECT 1 FROM projects WHERE name=? AND deleted=0 AND project_id<>?")
          .get(name, id);
        suffix++
      )
        name = `${base} (${suffix})`;
      const now = Date.now();
      const position =
        existing?.position ??
        Number(
          this.db
            .prepare("SELECT coalesce(min(position),1)-1 AS position FROM projects WHERE deleted=0")
            .get()!.position,
        );
      this.db
        .prepare(
          "INSERT INTO projects(project_id,host_id,name,name_overridden,position,pinned,deleted,created_at,updated_at) VALUES(?,'local',?,?,?,?,0,?,?) ON CONFLICT(project_id) DO UPDATE SET name=excluded.name,name_overridden=excluded.name_overridden,pinned=excluded.pinned,deleted=0,updated_at=excluded.updated_at",
        )
        .run(
          id,
          name,
          input.name !== undefined ? 1 : existing?.nameOverridden ? 1 : 0,
          position,
          input.pinned === undefined ? (existing?.pinned ? 1 : 0) : input.pinned ? 1 : 0,
          existing?.createdAt ?? now,
          now,
        );
      this.db.prepare("DELETE FROM project_roots WHERE project_id=?").run(id);
      paths.forEach((path, index) =>
        this.db
          .prepare("INSERT INTO project_roots VALUES(?,?,?,?)")
          .run(id, path, index, path === primary ? 1 : 0),
      );
      return this.requireProject(id);
    });
  }
  /** 删除仅隐藏容器，历史和目录保留。 */
  deleteProject(id: string): void {
    this.transaction(() => {
      this.requireProject(id);
      this.db
        .prepare("UPDATE projects SET deleted=1,updated_at=? WHERE project_id=?")
        .run(Date.now(), id);
    });
  }
  /** 空项目的并发准备只允许首个目录初始化生效。 */
  initializeProjectRoot(id: string, path: string): VirtualProject {
    return this.transaction(() => {
      const project = this.requireProject(id);
      if (project.deleted) throw new Error("project.not-found");
      return project.roots.length
        ? project
        : this.saveProject({ id, roots: [path], primaryRoot: path });
    });
  }
  /** 移动只改变归属，缺目录需要明确确认；不修改任何执行路径。 */
  moveTask(input: { task: ProjectTaskRef; projectId: string; addMissingRoot?: boolean }): void {
    this.transaction(() => {
      input = { ...input, task: this.storageTaskRef(input.task) };
      const row = this.row(input.task);
      if (!row || row.deleted === 1) throw new Error("project.task-not-found");
      const project = this.requireProject(input.projectId);
      if (project.deleted) throw new Error("project.not-found");
      if (!this.remoteSingleRoot && isRemoteWorkspaceIdentity(resolveWorkspaceKey(input.task)))
        throw new Error("project.cross-host-move");
      if (!project.roots.some((root) => root.rootPath === row.workspace_path)) {
        if (!input.addMissingRoot) throw new Error("project.root-not-in-project");
        if (this.remoteSingleRoot) throw new Error("project.remote-single-root-required");
        this.saveProject({
          id: project.id,
          roots: [...project.roots.map((root) => root.rootPath), String(row.workspace_path)],
        });
      }
      this.db
        .prepare(
          "UPDATE tasks SET project_id=?,project_ownership_decided=1 WHERE workspace_key=? AND task_id=?",
        )
        .run(project.id, resolveWorkspaceKey(input.task), input.task.taskId);
    });
  }
  /** 排序只接受本 Host 的完整活动项目集合，避免迟到列表覆盖新增项目。 */
  reorderProjects(ids: string[]): void {
    this.transaction(() => {
      const existing = this.projects();
      if (
        new Set(ids).size !== ids.length ||
        ids.length !== existing.length ||
        ids.some((id) => !existing.some((project) => project.id === id))
      )
        throw new Error("project.stale-order");
      ids.forEach((id, index) =>
        this.db.prepare("UPDATE projects SET position=? WHERE project_id=?").run(index, id),
      );
    });
  }
  /** 解析旧会话始终使用其已固定 cwd，显式执行目录快照优先。 */
  resolveSessionDirectories(task: ProjectTaskRef): ProjectDirectories {
    task = this.storageTaskRef(task);
    const row = this.row(task);
    const reservation = this.db
      .prepare("SELECT * FROM project_task_admissions WHERE workspace_key=? AND task_id=?")
      .get(resolveWorkspaceKey(task), task.taskId);
    const owner = row ?? reservation;
    const workspacePath = owner?.workspace_path ? String(owner.workspace_path) : task.workspacePath;
    const projectId = owner?.project_id ? String(owner.project_id) : null;
    const additional = owner?.execution_directories
      ? (JSON.parse(String(owner.execution_directories)) as string[])
      : // 兼容旧客户端后来写入的单目录行；项目移动或目录编辑不改变任务的执行快照。
        [];
    return {
      workspacePath,
      ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
      projectId,
      projectName: projectId ? readProjectName(this.db, projectId) : null,
      ...(reservation
        ? { creationProjectId: reservation.project_id ? String(reservation.project_id) : null }
        : {}),
      additionalDirectories: additional,
    };
  }
  /** 首发预留幂等且不伪造任务，组织事务仍由仓库统一拥有。 */
  reserveCreatedTask(
    input: Parameters<ProjectRepositoryContract["reserveCreatedTask"]>[0],
  ): ProjectDirectories {
    return this.transaction(() => {
      input = { ...input, task: this.storageTaskRef(input.task) };
      return reserveProjectTask(
        {
          db: this.db,
          remoteSingleRoot: this.remoteSingleRoot,
          readTask: () => this.row(input.task),
          readProject: (id) => this.requireProject(id),
          resolve: () => this.resolveSessionDirectories(input.task),
          reconcile: () => this.reconcileTask(input.task),
        },
        input,
      );
    });
  }
}
