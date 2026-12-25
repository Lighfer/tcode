import { isProxyMethodNotFoundError, type Event } from "@tcode/rpc";
import { ServiceChannels } from "@tcode/shared";
import type { TCodeTaskMeta } from "@tcode/shared";
import type {
  ControllerResyncParams,
  ControllerResyncResult,
  ControllerSubscribeParams,
  ControllerSubscribeResult,
  ControllerUnsubscribeParams,
  V4SessionDeletionPreview,
  V4SessionDeletionResult,
  WindowHostControllerTaskFrame,
  WindowHostControllerTaskRow,
  WindowHostControllerWorkspaceFrame,
  WindowHostTaskAddress,
} from "@tcode/shared/tcode-protocol-v4";
import { createServiceDescriptor } from "../descriptors.js";
import type {
  TCodeArchivedTaskDeletionPreviewBatchResult,
  TCodeArchivedTaskDeletionResult,
} from "#src/session/tcodeTaskService.js";
import type {
  TCodeTaskListItem,
  TCodeTaskListQuery,
  TCodeTaskListResult,
} from "../session/tcodeTaskListTypes.js";

export type WindowHostControllerMutation =
  | { kind: "pin"; pinned: boolean }
  | { kind: "archive"; archived: boolean }
  | { kind: "delete" }
  | { kind: "delete-archived" }
  | { kind: "mark-read"; expectedUnreadAt?: number }
  | { kind: "mark-unread"; expectedUpdatedAt?: number }
  | { kind: "open" }
  | { kind: "resume" };

export type WindowHostControllerTaskListItem = TCodeTaskListItem & {
  remoteSessionId?: string;
  sourceAvailability: "online" | "offline";
  liveStatus: WindowHostControllerTaskRow["liveStatus"];
  activity?: WindowHostControllerTaskRow["activity"];
};

export interface WindowHostControllerTaskListResult extends Omit<TCodeTaskListResult, "items"> {
  items: WindowHostControllerTaskListItem[];
}

export type WindowHostControllerFrame =
  | WindowHostControllerTaskFrame
  | WindowHostControllerWorkspaceFrame;

/** 归档仅实时发送；永久删除可由持久凭据补发，渲染层幂等清理离线缓存与 side pane。 */
export interface WindowHostTasksRemovedSignal {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  taskIds: string[];
  permanentlyDeleted?: boolean;
}

/** 桌面侧栏项目的显示顺序键，与侧栏偏好的 (hostId, projectId) 相同。 */
export interface ProjectDisplayOrderKey {
  hostId: string;
  projectId: string;
}

/**
 * 窗口级 Controller 服务只承载列表投影与跨 source 路由。
 * conversation/file/git/terminal 仍由 attachment 对应的 scoped facade 提供。
 */
export interface IWindowControllerService {
  previewArchivedTaskDeletion(params: {
    address: WindowHostTaskAddress;
  }): Promise<V4SessionDeletionPreview>;
  /** 一批地址的预检，结果按顺序；按原 source 分组，每组一次批量 RPC，单项失败只记在该项。 */
  previewArchivedTaskDeletions(params: {
    addresses: WindowHostTaskAddress[];
  }): Promise<TCodeArchivedTaskDeletionPreviewBatchResult>;
  permanentlyDeleteArchivedTask(params: {
    address: WindowHostTaskAddress;
    revision: string;
    operationId: string;
  }): Promise<V4SessionDeletionResult>;
  deleteArchivedTask(params: { address: WindowHostTaskAddress }): Promise<boolean>;
  deleteArchivedTasks(params: {
    address: WindowHostTaskAddress;
    taskIds: string[];
  }): Promise<TCodeArchivedTaskDeletionResult>;
  listTaskList(params: TCodeTaskListQuery): Promise<WindowHostControllerTaskListResult>;
  /** 返回原任务服务的持久化结果；列表活动投影不作为数据库版本或未读比较依据。 */
  mutateTask(params: {
    address: WindowHostTaskAddress;
    mutation: WindowHostControllerMutation;
  }): Promise<TCodeTaskMeta | null>;
  subscribeControllerV4(params: ControllerSubscribeParams): Promise<ControllerSubscribeResult>;
  resyncControllerV4(params: ControllerResyncParams): Promise<ControllerResyncResult>;
  unsubscribeControllerV4(params: ControllerUnsubscribeParams): Promise<void>;
  onDynamicControllerFrame(): Event<WindowHostControllerFrame>;
  onDynamicTasksRemovedSignal(): Event<WindowHostTasksRemovedSignal>;
  /**
   * 桌面 renderer 上报侧栏实际显示的项目顺序（置顶区在前），只供手机项目树投影使用。
   * 只有桌面 attachment 生效，手机 attachment 调用为空操作；不写 Host 的 projects.position。
   */
  setProjectDisplayOrder(params: { order: ProjectDisplayOrderKey[] }): Promise<void>;
}

export function isArchivedTaskDeletionBatchUnsupported(error: unknown): boolean {
  return isProxyMethodNotFoundError(error, "previewArchivedTaskDeletions");
}

export const IWindowControllerService = createServiceDescriptor<IWindowControllerService>(
  ServiceChannels.WindowController,
);
