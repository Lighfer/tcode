import type { TCodeTaskMeta } from "@tcode/shared";

/** 持库 Host 内的逻辑项目；目录状态只由项目服务派生。 */
export interface ProjectRoot {
  rootPath: string;
  /** 控制端远端投影补充；不写入 roots 表，不替代物理路径。 */
  workspaceIdentity?: string;
  position: number;
  isPrimary: boolean;
}

export interface VirtualProject {
  id: string;
  hostId: string;
  name: string;
  nameOverridden: boolean;
  roots: ProjectRoot[];
  position: number;
  pinned: boolean;
  deleted: boolean;
  createdAt: number;
  updatedAt: number;
  primaryRootStatus?: "available" | "missing" | "unavailable";
  legacySingleRoot?: true;
  directoryMatchPath?: string;
}

export interface ProjectTaskRef {
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
}

export type ProjectTask = TCodeTaskMeta & {
  projectId: string | null;
  hostId: string;
  pinned: boolean;
  archived: boolean;
};

export interface ProjectTree {
  /** 控制端现有远端连接的 authority；只由该连接投影，不持久化为项目或任务主键。 */
  hostIdentity?: string;
  /** 与任务行同事务读取的数据库事实版本，防止不同窗口的旧响应覆盖新投影。 */
  snapshotVersion?: number;
  projects: VirtualProject[];
  tasks: ProjectTask[];
  deletedTasks?: Array<ProjectTaskRef & { hostId: string }>;
  legacySingleRoot?: true;
}

export interface SaveProjectInput {
  id?: string;
  hostId?: string;
  name?: string;
  defaultName?: string;
  roots?: string[];
  primaryRoot?: string;
  pinned?: boolean;
  restoreProjectId?: string;
  /** 本机明确打开单个目录时在同一写事务内复用已有root，不改变明确新建语义。 */
  reuseExistingRoot?: boolean;
}

export interface ProjectDirectories {
  workspacePath: string;
  /** 任务 cwd；只在与 workspacePath 不同时出现（受管 worktree 任务）。 */
  cwd?: string;
  workspaceIdentity?: string;
  additionalDirectories: string[];
  projectId: string | null;
  /**
   * projectId 对应的项目名称，供 Host 写入模型请求的归属信息；未归类或项目行不存在时为 null。
   * 项目被删除（仅隐藏）后会话仍属于它，继续返回原名称。不返回该字段的旧 Host 视同 null。
   */
  projectName?: string | null;
  /** 仅在存在首发预留时返回；移动任务后重试仍按原请求的归属确认幂等性。 */
  creationProjectId?: string | null;
}

export const LEGACY_SINGLE_ROOT_PROJECT_PREFIX = "legacy-single-root:";

/** 同一数据库连接上的同步组织事务，不向调用者暴露 CLI 运行时或文件系统。 */
export interface ProjectRepositoryContract {
  /** 只供旧远端保留项目的一次性迁移；不扫描任务目录，不复活已删除容器。 */
  migrateRetainedProjects(roots: readonly string[]): void;
  readTree(options?: {
    includeDeleted?: boolean;
    includeDeletedTasks?: boolean;
    includeTasks?: boolean;
  }): ProjectTree;
  saveProject(input: SaveProjectInput): VirtualProject;
  deleteProject(id: string): void;
  initializeProjectRoot(id: string, path: string): VirtualProject;
  moveTask(input: { task: ProjectTaskRef; projectId: string; addMissingRoot?: boolean }): void;
  reorderProjects(ids: string[]): void;
  resolveSessionDirectories(task: ProjectTaskRef): ProjectDirectories;
  findCreationReceipts(input: {
    creationCommand: { clientId: string; commandId: string };
  }): Array<{ sessionId: string; directories: ProjectDirectories }>;
  reserveCreatedTask(
    input:
      | {
          task: ProjectTaskRef;
          projectId: string | null;
          creationCommand?: { clientId: string; commandId: string };
          additionalDirectories?: string[];
          cwd?: string;
          worktreeRoot?: string;
          forkedFromTaskId?: string;
        }
      | { task: ProjectTaskRef; parentTaskId: string },
  ): ProjectDirectories & { taskId: string };
  readTaskCwd(task: ProjectTaskRef): string | null;
  releaseReservedTask(input: { task: ProjectTaskRef }): "released" | "absent" | "kept";
  listTasksByWorktree(input: { worktreeRoot: string }): Array<
    ProjectTaskRef & {
      projectId: string | null;
      title: string;
      archived: boolean;
      /** 任务行创建时间（毫秒）；结果按它升序。 */
      createdAt: number;
    }
  >;
}
