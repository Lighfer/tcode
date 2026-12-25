import type { IServiceAccessor, ITCodeTaskService } from "@tcode/services";
import type { ProjectTask, ProjectTree, VirtualProject } from "@tcode/services";
import type {
  ManagedWorktreeEntry,
  RemoteTarget,
  WindowUnreadProjection,
  RemoteWorkspaceSessionEntry,
} from "@tcode/shared";
import type { CreateTaskRequest } from "@/app-shell/types.js";

/** key 只区分现有 Host 来源；项目和任务 identity 仍使用既有协议。 */
export interface ProjectSource {
  key: string;
  label: string;
  services: IServiceAccessor;
  remoteSessionId?: string;
  target?: RemoteTarget;
  retainedRoots: string[];
}

/** 只读服务投影；断连保留数据，但不允许通过旧代理写入。 */
export interface ProjectSourceSnapshot {
  source: ProjectSource;
  tree: ProjectTree;
  loading: boolean;
  online: boolean;
  error?: string;
}

export interface ProjectDirectoryView {
  snapshots: ProjectSourceSnapshot[];
  refresh(sourceKey?: string): Promise<void>;
  /** 元数据操作先取得 cwd 对应的原逻辑连接，不激活标签页或改绑另一个 attachment。 */
  prepareTaskService(
    sourceKey: string,
    task: { workspacePath: string; workspaceIdentity?: string },
  ): Promise<ITCodeTaskService>;
  /** 显式任务/文件导航复用现有连接入口；文件浏览可保留当前工作区及面板归属。 */
  navigateWorkspace(
    sourceKey: string,
    path: string,
    identity: string | undefined,
    onReady: (target: {
      workspacePath: string;
      workspaceIdentity?: string;
      remoteSessionId?: string;
    }) => void,
    options?: { activateWorkspace?: boolean },
  ): Promise<void>;
  /** 编辑器只持有未提交表单，保存通过项目服务；离线来源不能发起修改。 */
  editProject(sourceKey: string, projectId?: string): void;
  /** 目录准备与导航由根层串行裁决，旧点击或已切走的界面不能被迟到结果重新激活。 */
  openProjectDraft(
    sourceKey: string,
    projectId: string,
    onCreateTask: (request: CreateTaskRequest) => void,
  ): Promise<void>;
  findTask(
    workspacePath: string,
    workspaceIdentity: string | undefined,
    taskId: string,
  ): { source: ProjectSource; task: ProjectTask; project?: VirtualProject } | undefined;
  unreadCount: number;
  unreadProjection: WindowUnreadProjection;
}

export interface LogicalProjectsProps {
  activeWorkspacePath: string;
  activeWorkspaceIdentity?: string;
  activeTaskId: string | null;
  sortBy?: "created" | "updated";
  isDesktop?: boolean;
  onCreateTask(request: CreateTaskRequest): void;
  onSelectTask(path: string, taskId: string, identity?: string, expectedUnreadAt?: number): void;
  onOpenFiles(path: string, identity?: string): void;
  onOpenWorktrees?(project: VirtualProject): void;
}

/** 本机远端入口元数据命令由Root历史写队列拥有；不删除远端数据、不自动连接。 */
export interface ProjectRemoteEntryActions {
  remove(workspaceKeys: string[]): Promise<RemoteWorkspaceSessionEntry[]>;
  restore(entries: readonly RemoteWorkspaceSessionEntry[]): Promise<void>;
}

export type {
  ManagedWorktreeEntry,
  ManagedWorktreeInventoryEntry,
  ManagedWorktreeTaskRef as ManagedWorktreeTask,
} from "@tcode/shared";

/** 本地 Worktrees 弹窗按源仓库分组的展示投影。 */
export interface ManagedWorktreeGroup {
  sourceRoot: string;
  worktrees: ManagedWorktreeEntry[];
}

export type {
  IManagedWorktreeInventoryService,
  IManagedWorktreeService,
  ProjectTask,
  ProjectTaskRef,
  VirtualProject,
  ProjectTree,
} from "@tcode/services";

/** 只读设备呈现，身份来自既有Host来源，不建立Source Server目录。 */
export interface RemoteProjectHost {
  id: string;
  kind: "ssh" | "wsl" | "docker" | "server";
}
