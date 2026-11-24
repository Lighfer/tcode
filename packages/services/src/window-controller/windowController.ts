import type { Event } from "@tcode/rpc";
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
import type { TCodeArchivedTaskDeletionResult } from "#src/session/tcodeTaskService.js";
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

/**
 * 窗口级 Controller 服务只承载列表投影与跨 source 路由。
 * conversation/file/git/terminal 仍由 attachment 对应的 scoped facade 提供。
 */
export interface IWindowControllerService {
  previewArchivedTaskDeletion(params: {
    address: WindowHostTaskAddress;
  }): Promise<V4SessionDeletionPreview>;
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
}

export const IWindowControllerService = createServiceDescriptor<IWindowControllerService>(
  ServiceChannels.WindowController,
);
