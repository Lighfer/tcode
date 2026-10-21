import { ServiceChannels } from "@tcode/shared";
import type {
  TraceId,
  TCodeAgentMcpServer,
  TCodeDeliveryKind,
  TCodeMessageWithParts,
  ModelSelection,
  TCodePermissionRequestParams,
  TCodeProviderRuntimeHeadersRequestParams,
  TCodeUserInputRequestParams,
  TCodeUserInputResponse,
  TCodeSessionInfo,
  TCodeSessionImportHistory,
  TCodeSessionEvent,
  TCodeSessionMode,
  TCodeSessionPersistence,
  TCodeSessionStateSnapshot,
  TCodeStateUpdatedNotification,
  TCodeWorkspacePresentation,
} from "@tcode/shared";
import { createServiceDescriptor } from "#src/descriptors.js";
import type { ProviderRuntimeHeadersUiResponse } from "#src/tcode-agent/tcodeAgent.js";

export interface TCodeSessionWorkspaceTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
}

export type TCodeSessionReadWorkspacePresentationParams = TCodeSessionWorkspaceTarget;

export interface TCodeTaskTarget extends TCodeSessionWorkspaceTarget {
  sessionId: string;
}

export interface TCodeSessionCreateParams extends TCodeSessionWorkspaceTarget {
  /** 项目归属由 Host 预留；执行目录从同一任务预留解析，不进入 CLI 组织状态。 */
  projectId?: string | null;
  /** 仅导入事务使用的预分配 ID；普通新会话继续由 Agent 分配。 */
  sessionId?: string;
  sessionTraceId?: TraceId;
  parentSessionId?: string;
  mode?: TCodeSessionMode;
  model?: ModelSelection;
  persistence?: TCodeSessionPersistence;
  thoughtLevel?: string;
  mcpServers?: TCodeAgentMcpServer[];
  importedHistory?: TCodeSessionImportHistory;
}

export interface TCodeSessionResumeParams extends TCodeTaskTarget {
  model?: ModelSelection;
  thoughtLevel?: string;
  mcpServers?: TCodeAgentMcpServer[];
  /**
   * 默认广播 resume 得到的历史快照，并让 shadow 订阅请求初始 snapshot。
   * 续聊发送前的 runtime 预恢复会关闭它，避免旧终态快照覆盖本地已开始的新输入运行态。
   */
  broadcastSnapshot?: boolean;
}

export interface TCodeSessionListParams extends TCodeSessionWorkspaceTarget {
  /** 导入恢复按 ID 精确读取，不能把分页未命中当成原会话已丢失。 */
  sessionIds?: string[];
  includeArchived?: boolean;
  limit?: number;
}

export interface TCodeSessionReadParams extends TCodeTaskTarget {
  deliveryKind?: TCodeDeliveryKind;
  messageLimit?: number;
  afterSeq?: number;
}

export interface TCodeSessionMessagesParams extends TCodeTaskTarget {
  afterMessageId?: string;
  limit?: number;
}

export interface TCodeSessionEventsParams extends TCodeTaskTarget {
  afterSeq?: number;
  limit?: number;
}

export interface TCodeSessionSetModelParams extends TCodeTaskTarget {
  model: ModelSelection;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface TCodeSessionSetThoughtLevelParams extends TCodeTaskTarget {
  thoughtLevel?: string;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface TCodeSessionSetModeParams extends TCodeTaskTarget {
  mode: TCodeSessionMode;
  expectedRevision?: number;
}

export interface TCodeSessionRespondProviderRuntimeHeadersParams extends TCodeTaskTarget {
  requestId: string;
  response: ProviderRuntimeHeadersUiResponse;
}

export interface TCodeSessionSubscribeParams extends TCodeTaskTarget {
  deliveryKind: TCodeDeliveryKind;
  afterSeq?: number;
  includeSnapshot?: boolean;
  eventCoalescing?: {
    mode: "background-summary";
    intervalMs?: number;
  };
}

export type TCodeSessionServiceEvent =
  | { type: "session.event"; event: TCodeSessionEvent }
  | { type: "state.updated"; notification: TCodeStateUpdatedNotification }
  | { type: "permission.request"; request: TCodePermissionRequestParams }
  | { type: "userInput.request"; request: TCodeUserInputRequestParams }
  | {
      type: "userInput.response";
      requestId: string;
      response: TCodeUserInputResponse;
    }
  | { type: "providerRuntimeHeaders.request"; request: TCodeProviderRuntimeHeadersRequestParams }
  | { type: "snapshot"; snapshot: TCodeSessionStateSnapshot };

export interface TCodeSessionInitializeResult {
  available: boolean;
  workspaceKey: string;
  protocolName?: string;
  protocolVersion?: number;
  transportKind?: "stdio" | "websocket";
  reason?: string;
  reasonCode?: "provider_not_ready";
}

export interface TCodeSessionWorkspaceRuntimeIdentity {
  generation: number;
  identity: string;
  processId?: number;
  workspaceKey: string;
}

export interface ITCodeSessionService {
  initializeWorkspace(params: TCodeSessionWorkspaceTarget): Promise<TCodeSessionInitializeResult>;
  getWorkspaceRuntimeIdentity(
    params: TCodeSessionWorkspaceTarget,
  ): Promise<TCodeSessionWorkspaceRuntimeIdentity>;
  readWorkspacePresentation(
    params: TCodeSessionReadWorkspacePresentationParams,
  ): Promise<TCodeWorkspacePresentation>;
  createSession(params: TCodeSessionCreateParams): Promise<TCodeSessionStateSnapshot>;
  resumeSession(params: TCodeSessionResumeParams): Promise<TCodeSessionStateSnapshot>;
  listSessions(params: TCodeSessionListParams): Promise<TCodeSessionInfo[]>;
  readSession(params: TCodeSessionReadParams): Promise<TCodeSessionStateSnapshot>;
  readSessionMessages(params: TCodeSessionMessagesParams): Promise<TCodeMessageWithParts[]>;
  readSessionEvents(params: TCodeSessionEventsParams): Promise<TCodeSessionEvent[]>;
  promoteDeferredDraftSession(params: TCodeTaskTarget): Promise<void>;
  closeSession(params: TCodeTaskTarget): Promise<void>;
  closeDeferredDraftSession(params: TCodeTaskTarget): Promise<boolean>;
  setModel(params: TCodeSessionSetModelParams): Promise<TCodeSessionStateSnapshot>;
  setThoughtLevel(params: TCodeSessionSetThoughtLevelParams): Promise<TCodeSessionStateSnapshot>;
  setMode(params: TCodeSessionSetModeParams): Promise<TCodeSessionStateSnapshot>;
  // M5 删波次 2：onDynamicSessionEvent（旧 session/subscribe 词表的 renderer 订阅面）
  // 已删除——v4 UI 走 agentService 的 conversation/sessions-index 帧通道，
  // 该方法在 renderer 侧已无任何调用者（grep packages/ui packages/desktop 为零）。
}

export const ITCodeSessionService = createServiceDescriptor<ITCodeSessionService>(
  ServiceChannels.TCodeSession,
);
