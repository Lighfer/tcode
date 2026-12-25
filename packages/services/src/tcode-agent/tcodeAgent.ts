import type {
  ContextComposition,
  ContextCompositionChangedEvent,
  ModelRequestMetricsFact,
  V4SessionDataParams,
  V4SessionDataMeasureResult,
  V4SessionDataPurgeResult,
  V4SessionDeletionExecuteParams,
  V4SessionDeletionParams,
  V4SessionDeletionPreview,
  V4SessionDeletionPreviewBatchParams,
  V4SessionDeletionPreviewBatchResult,
  V4SessionDeletionResult,
} from "@tcode/shared/tcode-protocol-v4";
import type { AgentProcessExitCause } from "@tcode/shared/agent-crash-diagnostic";
import type { TCodeAgentContextCompositionParams } from "#src/tcode-agent/contextCompositionClient.js";
import type {
  TCodeAgentPluginMentionItemsParams,
  TCodeAgentPluginMentionItemsResult,
} from "#src/tcode-agent/pluginHostQueriesClient.js";
import type {
  BackgroundBashOutputResult,
  SessionDebugSnapshot,
  TCodeSessionContentProfile,
} from "@tcode/shared";
/* eslint-disable max-lines -- TCode agent service 接口集中声明 protocol/session/workspace 方法，拆分会增加 service descriptor 迁移成本。 */
import type { Event, IDisposable } from "@tcode/rpc";
import { ServiceChannels } from "@tcode/shared";
import type { AppUsageRange, AppUsageSnapshot, TCodeTaskTokenUsageResult } from "@tcode/shared";
import type { DynamicWorkflowMode, DynamicWorkflowClientConfig } from "@tcode/shared";
import type { TCodeAutomation, TCodeAutomationRun } from "@tcode/shared";
import type {
  TCodeStorageStartupState,
  TCodeDeliveryKind,
  TCodeAgentMcpServer,
  TCodeBackgroundTurnAttribution,
  TraceId,
  TCodeSessionCompactResult,
  TCodeSessionGoalAction,
  TCodeSessionGoalResult,
  TCodeMessageWithParts,
  ModelSelection,
  TCodeSessionImportHistory,
  TCodePermissionRequestParams,
  AgentLaneResourceSample,
  TCodeMcpTelemetryEvent,
  TCodeMcpResourceSample,
  TCodeToolExecResource,
  TCodeProcessChildProcess,
  TCodeMcpListResult,
  TCodePluginsListResult,
  TCodePluginsOverviewResult,
  TCodePluginsMarketplaceMutationResult,
  TCodePluginsInstallResult,
  TCodePluginsReferenceCatalogResult,
  TCodeSkillsReferenceCatalogResult,
  TCodeMcpReadResourceResult,
  TCodeMcpUiCallToolResult,
  TCodeMcpUiCancelCallResult,
  TCodeMcpUiReadResourceResult,
  TCodeMcpUiListResourcesResult,
  TCodeMcpUiAppToolAcceptedResult,
  TCodeMcpUiRegisterAppToolsResult,
  TCodeMcpUiUnregisterAppToolsResult,
  TCodeMcpUiListResourceTemplatesResult,
  TCodePluginsListUiSurfacesResult,
  TCodeWorkflowsDeleteResult,
  TCodeWorkflowsForRunResult,
  TCodeWorkflowsGetResult,
  TCodeWorkflowsListResult,
  TCodeWorkflowsMoveResult,
  TCodeWorkflowsRunsResult,
  TCodeWorkflowsSaveResult,
  TCodeWorkflowsUpdateMetaResult,
  TCodePluginsUninstallResult,
  TCodePluginsRestoreBuiltinResult,
  TCodePluginsConfigureResult,
  TCodePluginsDescribeResult,
  TCodePluginsValidateResult,
  TCodePluginsSetEnabledResult,
  TCodePluginsWorkspaceTrustResult,
  TCodePluginsCancelOperationResult,
  TCodePluginOperationProgressNotification,
  TCodeProviderRuntimeHeadersRequestParams,
  TCodeProviderTestModelConnectivityParams,
  TCodeProviderTestModelConnectivityResult,
  TCodeUserInputRequestParams,
  TCodeUserInputResponse,
  TCodeSessionEvent,
  TCodeSessionInfo,
  TCodeSessionMode,
  TCodeSessionPersistence,
  TCodeSessionSendResult,
  TCodeSessionRequestRuntimePreferencesParams,
  TCodeSessionRuntimePreferencesResult,
  TCodeSessionStateSnapshot,
  TCodeSessionSubagentsResult,
  TCodeStateUpdatedNotification,
  TCodeTaskClientMode,
  TCodeBrowserAmbientContext,
  TCodeWorkspacePresentation,
  TCodeWorkspaceGenerateTextResult,
  TCodeWorkspaceGenerateTextParams,
  TCodeWorkspaceCancelGenerateTextResult,
  TCodeWorkspaceHookTrustGrantResult,
} from "@tcode/shared";
import type {
  ClientHello,
  CommandAck,
  CommandEnvelope,
  CommandKey,
  CommandsQueryResult,
  ConversationTopicWireCandidate,
  ConversationTelemetryFact,
  CuaPermissionObservation,
  ConversationRowTarget,
  HelloMessage,
  SessionsIndexTopicWireCandidate,
  V4AttachmentBeginResult,
  V4AttachmentChunkResult,
  V4AttachmentCommitResult,
  V4AttachmentPreviewSourceResult,
  V4AttachmentReadResult,
  V4ConversationAttachmentReadResult,
  V4ConversationAttachmentStatResult,
  V4ConnectionFlowState,
  V4ConversationFileChangesResult,
  V4ConversationFileRewindPreviewResult,
  V4ConversationPlansResult,
  V4ConversationWorkflowRunEventsResult,
  V4ConversationWorkflowRunArtifactDataResult,
  V4ConversationWorkflowRunArtifactReadResult,
  V4ConversationWorkflowRunArtifactsResult,
  V4ConversationWorkflowRunNodeResultResult,
  V4ConversationWorkflowRunWorkspaceResult,
  V4ConversationWorkflowRunsResult,
  V4ConversationRowsRangeResult,
  V4ConversationResyncResult,
  V4ConversationSubscribeResult,
  V4SessionsIndexSubscribeResult,
  V4WorkspaceConfigSubscribeResult,
  WorkspaceConfigTopicWireCandidate,
} from "@tcode/shared/tcode-protocol-v4";
import { createServiceDescriptor } from "../descriptors.js";

export * from "./tcodeAgentPluginParams.js";
export * from "./tcodeAgentWorkflowParams.js";
export type { TCodeAgentContextCompositionParams } from "#src/tcode-agent/contextCompositionClient.js";
export type {
  TCodeAgentPluginMentionItemsParams,
  TCodeAgentPluginMentionItemsResult,
} from "#src/tcode-agent/pluginHostQueriesClient.js";
import type {
  TCodeAgentAddPluginMarketplaceParams,
  TCodeAgentAutomationIdParams,
  TCodeAgentCancelPluginOperationParams,
  TCodeAgentConfigurePluginParams,
  TCodeAgentResetPluginConfigParams,
  TCodeAgentCreateAutomationParams,
  TCodeAgentDeleteAutomationRunParams,
  TCodeAgentDescribePluginParams,
  TCodeAgentInstallPluginParams,
  TCodeAgentListMcpServerStatusesParams,
  TCodeAgentPluginViewParams,
  TCodeAgentPluginReferenceCatalogParams,
  TCodeAgentSkillReferenceCatalogParams,
  TCodeAgentReadMcpResourceParams,
  TCodeAgentReadMcpResourceForUiParams,
  TCodeAgentListMcpResourcesForUiParams,
  TCodeAgentAppToolCallForUiParams,
  TCodeAgentAppToolInstanceForUiParams,
  TCodeAgentRegisterAppToolsForUiParams,
  TCodeAgentResolveAppToolCallForUiParams,
  TCodeAgentMcpResourceSubscriptionForUiParams,
  TCodeAgentCallMcpToolForUiParams,
  TCodeAgentCancelMcpToolCallForUiParams,
  TCodeAgentResolveSuggestedPluginReferenceParams,
  TCodeAgentRemovePluginMarketplaceParams,
  TCodeAgentRestoreBuiltinPluginParams,
  TCodeAgentSetPluginEnabledParams,
  TCodeAgentSetWorkspacePluginTrustParams,
  TCodeAgentSetAutomationEnabledParams,
  TCodeAgentUninstallPluginParams,
  TCodeAgentUpdatePluginMarketplaceParams,
  TCodeAgentUpdatePluginParams,
  TCodeAgentUpdateAutomationParams,
  TCodeAgentValidatePluginParams,
  TCodeAgentWorkspaceTarget,
} from "./tcodeAgentPluginParams.js";
import type {
  TCodeAgentDeleteSavedWorkflowParams,
  TCodeAgentFindSavedWorkflowForRunParams,
  TCodeAgentGetSavedWorkflowParams,
  TCodeAgentListSavedWorkflowRunsParams,
  TCodeAgentListSavedWorkflowsParams,
  TCodeAgentMoveSavedWorkflowParams,
  TCodeAgentSaveSavedWorkflowFromRunParams,
  TCodeAgentUpdateSavedWorkflowMetaParams,
} from "./tcodeAgentWorkflowParams.js";

export interface TCodeAgentSessionTarget extends TCodeAgentWorkspaceTarget {
  sessionId: string;
}

export interface TCodeAgentResumeSessionParams extends TCodeAgentSessionTarget {
  /** 当前执行实例的附加目录，由 Host 项目存储解析。 */
  additionalDirectories?: string[];
  model?: ModelSelection;
  thoughtLevel?: string;
  mcpServers?: TCodeAgentMcpServer[];
  // 冷恢复会重建 runtime，工具面隔离必须和 create 保持同一安全边界（CUA 只放行 tcode-cua 工具、
  // 禁 Bash 等）。否则 resume 后模型可见工具面/执行权限会比创建时更宽。
  toolAllowlist?: string[];
  toolDenylist?: string[];
}

export interface TCodeAgentInitializeResult {
  available: boolean;
  workspaceKey: string;
  protocolName?: string;
  protocolVersion?: number;
  transportKind?: "stdio" | "websocket";
  reason?: string;
  reasonCode?: "provider_not_ready";
}

export interface TCodeAgentRunAutomationNowResult {
  status: "queued" | "duplicate";
}

export interface TCodeAgentWorkspaceRuntimeIdentity {
  generation: number;
  identity: string;
  processId?: number;
  workspaceKey: string;
}

export const TCODE_AGENT_RUNTIME_UNAVAILABLE_CODE = "TCODE_AGENT_RUNTIME_UNAVAILABLE";

export type TCodeAgentRuntimePolicy = "start-if-needed" | "existing-only";

export interface TCodeAgentRuntimeLifecycleEvent extends TCodeAgentWorkspaceTarget {
  workspaceKey: string;
  runtimeIdentity: TCodeAgentWorkspaceRuntimeIdentity;
  state: "available" | "unavailable";
}

/**
 * runtime 进程意外退出（晚于同一进程的 unavailable，退出码已知）。只用于向用户说明原因；
 * 回合、子代理的收口由 CLI 投影在重连后给出，界面不据此改写会话状态。
 */
export interface TCodeAgentRuntimeExitedEvent extends TCodeAgentWorkspaceTarget {
  workspaceKey: string;
  runtimeIdentity: TCodeAgentWorkspaceRuntimeIdentity;
  exitCode: number | null;
  signal: string | null;
  cause?: AgentProcessExitCause;
  exitedAt: number;
}

export type TCodeAgentCuaPermissionObservation = CuaPermissionObservation &
  TCodeAgentWorkspaceTarget;

export interface TCodeAgentCreateSessionParams extends TCodeAgentWorkspaceTarget {
  /** Host 普通新建的幂等命令；由门面交给原生 V4，不作为 legacy RPC 凭据。 */
  creationCommand?: { clientId: string; commandId: string };
  /** 项目组织归属只供 Host 使用，不转发到 CLI wire。 */
  projectId?: string | null;
  /** 当前执行实例的附加目录，由 Host 项目存储解析。 */
  additionalDirectories?: string[];
  sessionId?: string;
  sessionTraceId?: TraceId;
  parentSessionId?: string;
  mode?: TCodeSessionMode;
  model?: ModelSelection;
  persistence?: TCodeSessionPersistence;
  thoughtLevel?: string;
  /** automation 执行会话关闭模型二次命名，保持首条用户 query 作为稳定标题。 */
  titleGenerationEnabled?: boolean;
  mcpServers?: TCodeAgentMcpServer[];
  toolAllowlist?: string[];
  toolDenylist?: string[];
  importedHistory?: TCodeSessionImportHistory;
}

export interface TCodeAgentListSessionsParams extends TCodeAgentWorkspaceTarget {
  sessionIds?: string[];
  runtimePolicy?: TCodeAgentRuntimePolicy;
  includeArchived?: boolean;
  limit?: number;
}

export interface TCodeAgentListSessionSubagentsParams extends TCodeAgentSessionTarget {
  endedCursor?: string;
  endedLimit?: number;
  /** 远程 workspace 的宿主连接身份；只用于选择现有 Host，不进入 CLI wire query。 */
  remoteSessionId?: string;
}

export interface TCodeAgentAppUsageParams {
  range: AppUsageRange;
  timeZone?: string;
}

export interface TCodeAgentTaskTokenUsageParams extends TCodeAgentSessionTarget {}

export interface TCodeAgentReadSessionParams extends TCodeAgentSessionTarget {
  deliveryKind?: TCodeDeliveryKind;
  messageLimit?: number;
  afterSeq?: number;
  /** 被动索引/观察者只能读取现有 runtime，禁止为了读快照拉起 session。 */
  runtimePolicy?: TCodeAgentRuntimePolicy;
  /** "index" 仅供 task index：返回剥离大载荷的同结构 snapshot，禁止回写 UI 状态。 */
  contentProfile?: TCodeSessionContentProfile;
}

export interface TCodeAgentReadSessionMessagesParams extends TCodeAgentSessionTarget {
  afterMessageId?: string;
  limit?: number;
  direction?: "forward" | "backward";
}

export interface TCodeAgentReadSessionEventsParams extends TCodeAgentSessionTarget {
  afterSeq?: number;
  limit?: number;
  /** App 后台状态读取只观察现有 CLI，不因 runtime 消失重启。 */
  runtimePolicy?: TCodeAgentRuntimePolicy;
}

export type TCodeAgentReadWorkspacePresentationParams = TCodeAgentWorkspaceTarget;

export interface TCodeAgentGrantWorkspaceHookTrustParams extends TCodeAgentWorkspaceTarget {
  bundleDigest: string;
  hookDeclarationDigest: string;
}

export interface TCodeAgentSendPromptParamsBase extends TCodeAgentSessionTarget {
  modelSelection?: ModelSelection;
  modelSelectionBasis?: ModelSelection;
  modelExecution?: import("@tcode/shared/tcode-protocol-v4").CommandPayloadMap["sendText"]["modelExecution"];
  inputId?: string;
  queryId?: string;
  messageId?: string;
  sessionTraceId?: TraceId;
  content: string;
  attachments?: Record<string, unknown>[];
  /** provider-only 的当前 IAB 状态；UI/session persistence 仍使用 content 原文。 */
  browserAmbientContext?: TCodeBrowserAmbientContext;
  clientMode?: TCodeTaskClientMode;
  expectedRevision?: number;
  expectedProviderRevision?: string;
  runtimeProviderHeaders?: Record<string, string>;
  toolDenylist?: string[];
}

export type TCodeAgentSendPromptParams = TCodeAgentSendPromptParamsBase &
  TCodeBackgroundTurnAttribution;

export interface TCodeAgentCompactParams extends TCodeAgentSessionTarget {
  inputId?: string;
  instructions?: string;
  expectedRevision?: number;
}

export interface TCodeAgentGoalParams extends TCodeAgentSessionTarget {
  inputId?: string;
  action: TCodeSessionGoalAction;
  objective?: string;
  expectedRevision?: number;
}

export interface TCodeAgentSetModelParams extends TCodeAgentSessionTarget {
  model: ModelSelection;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface TCodeAgentSetThoughtLevelParams extends TCodeAgentSessionTarget {
  thoughtLevel?: string;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface TCodeAgentSetModeParams extends TCodeAgentSessionTarget {
  mode: TCodeSessionMode;
  expectedRevision?: number;
}

export interface TCodeAgentGenerateWorkspaceTextParams extends TCodeAgentWorkspaceTarget {
  selection: TCodeWorkspaceGenerateTextParams["selection"];
  prompt?: string;
  messages?: TCodeWorkspaceGenerateTextParams["messages"];
  tools?: TCodeWorkspaceGenerateTextParams["tools"];
  querySource: string;
  maxOutputTokens?: number;
  /**
   * 跨进程取消句柄。`signal` 只在同进程调用方可用：RPC 实参按 JSON 序列化，
   * AbortSignal 没有可枚举字段，跨进程落地成 `{}`，服务侧读到的不是 AbortSignal。
   * Renderer 等跨进程调用方改为自带稳定 operationId，再用 cancelWorkspaceGenerateText 取消。
   */
  operationId?: string;
  signal?: AbortSignal;
  /**
   * 协议层 RPC 超时。thinking 模型的长请求会超过协议 client 默认的
   * 3 分钟；调用方必须把自身 deadline 透传到这里，否则默认超时先触发、
   * 还会被 onRequestTimeout 误判 stale 杀进程。
   */
  requestTimeoutMs?: number;
}

export interface TCodeAgentCancelWorkspaceGenerateTextParams extends TCodeAgentWorkspaceTarget {
  /** 与 generateWorkspaceText 同一次请求携带的 operationId。 */
  operationId: string;
}

export interface TCodeAgentTestModelConnectivityParams extends TCodeAgentWorkspaceTarget {
  selection: TCodeProviderTestModelConnectivityParams["selection"];
  signal?: AbortSignal;
}

// 合并时曾混用 Agent 完整鉴权响应；UI 只能回传请求校验，账号鉴权必须由 Host 合成。
export type ProviderRuntimeHeadersUiResponse =
  | { headersApplied: true; runtimeProviderHeaders: Record<string, string>; errorMessage?: string }
  | { headersApplied: false; errorMessage?: string };

export interface TCodeAgentRespondProviderRuntimeHeadersParams extends TCodeAgentSessionTarget {
  requestId: string;
  response: ProviderRuntimeHeadersUiResponse;
}

export interface TCodeAgentSessionRuntimePreferencesRequest extends TCodeSessionRequestRuntimePreferencesParams {
  requestId: string;
}

export interface TCodeAgentRespondSessionRuntimePreferencesParams {
  requestId: string;
  resolution:
    | { status: "resolved"; preferences: TCodeSessionRuntimePreferencesResult }
    | { status: "failed"; message: string };
}

export interface TCodeAgentSessionSubscribeParams extends TCodeAgentSessionTarget {
  deliveryKind: TCodeDeliveryKind;
  afterSeq?: number;
  includeSnapshot?: boolean;
  eventCoalescing?: {
    mode: "background-summary";
    intervalMs?: number;
  };
}

// ── v4 conversation 通道（竖切）──
// host 只做转发：subscribe/unsubscribe/command 透传给 CLI v4 gateway，
// v4/conversation/frame 通知按 workspace fan-out 给 renderer。

export interface TCodeAgentConversationSubscribeParams extends TCodeAgentSessionTarget {
  /** 仅重试仍为当前事实的失败初始化attempt，不代表新会话或权限授权。 */
  retryInitialization?: string;
  /** 水位不变量：仅当客户端真持有该时刻一致状态才允许带。 */
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
}

export interface TCodeAgentConversationUnsubscribeParams extends TCodeAgentWorkspaceTarget {
  subscriptionId: string;
  runtimePolicy?: TCodeAgentRuntimePolicy;
}

export interface TCodeAgentConversationResyncParams extends TCodeAgentWorkspaceTarget {
  subscriptionId: string;
  base: { logEpoch: string; seq: number } | null;
  forceSnapshot?: boolean;
  runtimePolicy?: TCodeAgentRuntimePolicy;
}

/** 行分页 query（rows/range）：按游标向上取一窗历史行。 */
export interface TCodeAgentConversationRowsRangeParams extends TCodeAgentSessionTarget {
  /** 取 rowId < beforeRowId 的行；缺省 = 从当前尾部向前。 */
  beforeRowId?: number;
  /** 1..rowsRangeMaxLimit（200）。 */
  limit: number;
}

/** 当前有效分支里的终态 ExitPlanMode 目录。 */
export type TCodeAgentConversationPlansParams = TCodeAgentSessionTarget;

/** workflow run 的事件日志分页（详情页审计面）；cursor = journal sequence。 */
export interface TCodeAgentConversationWorkflowRunEventsParams extends TCodeAgentSessionTarget {
  runId: string;
  afterSequence?: number;
  limit?: number;
}

/** dwf run 的枚举（重启后的发现查询）。 */
export interface TCodeAgentConversationWorkflowRunsParams extends TCodeAgentSessionTarget {
  limit?: number;
}

// ── dwf 用户面产物──
// ⚠ 术语：artifact = 脚本经 `artifact.*` 发布给**用户**看的产出（文件 / markdown / 预置看板），
// 不是 run 的顶层返回值（引擎内部对后者的同名叫法）。

/** 产物清单；UI 冷恢复与中枢详情的 durable 读法。 */
export interface TCodeAgentConversationWorkflowRunArtifactsParams extends TCodeAgentSessionTarget {
  runId: string;
}

/** 预置看板的取数面；cursor = journal sequence（严格大于）。 */
export interface TCodeAgentConversationWorkflowRunArtifactDataParams extends TCodeAgentSessionTarget {
  runId: string;
  artifactId: string;
  afterSequence?: number;
  limit?: number;
}

/** 内容产物的字节，一次一块（≤ 512 KiB，形状逐字照 attachmentRead）。 */
export interface TCodeAgentConversationWorkflowRunArtifactReadParams extends TCodeAgentSessionTarget {
  runId: string;
  artifactId: string;
  version: number;
  offset: number;
  limit: number;
}

// ── dwf 工作区 transcript──
/** 轻行清单：一个 run 的 files.* / git.* / world.run 行，不带正文。 */
export interface TCodeAgentConversationWorkflowRunWorkspaceParams extends TCodeAgentSessionTarget {
  runId: string;
}

/** 一个工作区节点的正文，按 maxBytes 保形有界化（缺省与上限在 CLI 网关侧）。 */
export interface TCodeAgentConversationWorkflowRunNodeResultParams extends TCodeAgentSessionTarget {
  runId: string;
  siteId: string;
  ordinal: number;
  maxBytes?: number;
}

export interface TCodeAgentBackgroundBashOutputParams extends TCodeAgentSessionTarget {
  workId: string;
}

export interface TCodeAgentConversationFileChangesParams extends TCodeAgentSessionTarget {
  target: ConversationRowTarget;
  baseRevision: number;
  baseLogEpoch: string;
}

export interface TCodeAgentConversationFileRewindPreviewParams extends TCodeAgentSessionTarget {
  target: ConversationRowTarget;
  baseRevision: number;
  baseLogEpoch: string;
}

/**
 * Host 进程内的受管 worktree 服务发送命令时设置的标记。只有带此标记的命令可以携带
 * createSession.cwd / worktreeCreation 与 forkAssistant.targetCwd；Symbol 键无法经 RPC 序列化伪造。
 */
export const HOST_WORKTREE_COMMAND: unique symbol = Symbol("tcode.hostWorktreeCommand");

export interface TCodeAgentConversationCommandParams extends TCodeAgentWorkspaceTarget {
  /** 项目组织归属只供 Host 使用，不转发到 CLI wire。 */
  projectId?: string | null;
  envelope: CommandEnvelope;
  /** 只有 Host 进程内的受管 worktree 服务设置（见 HOST_WORKTREE_COMMAND）。 */
  [HOST_WORKTREE_COMMAND]?: true;
  /** 仅 host 内部用于 Browser Use runtime 边界，不进入 v4 wire envelope。 */
  clientMode?: TCodeTaskClientMode;
}

export interface TCodeAgentCommandsQueryParams extends TCodeAgentWorkspaceTarget {
  clock?: true;
  commands: CommandKey[];
}

/** UI 不携带 connectionId；connection scope 以 trusted carrier 注入 wire identity。 */
export interface TCodeAgentAttachmentBeginParams extends TCodeAgentSessionTarget {
  uploadId: string;
  fileName: string;
  mime: string;
  totalBytes: number;
  totalChunks: number;
  checksum: string;
}

export interface TCodeAgentAttachmentChunkParams extends TCodeAgentSessionTarget {
  uploadId: string;
  chunkIndex: number;
  dataBase64: string;
}

export interface TCodeAgentAttachmentTerminalParams extends TCodeAgentSessionTarget {
  uploadId: string;
}

export interface TCodeAgentAttachmentReadParams extends TCodeAgentSessionTarget {
  ref: string;
  target?: ConversationRowTarget;
  attachmentIndex?: number;
  offset: number;
  limit: number;
}

export interface TCodeAgentConversationAttachmentReadParams extends TCodeAgentSessionTarget {
  ref: string;
  target: ConversationRowTarget;
  attachmentIndex: number;
  offset: number;
  limit: number;
}

export interface TCodeAgentConversationAttachmentStatParams extends TCodeAgentSessionTarget {
  ref: string;
  target: ConversationRowTarget;
  attachmentIndex: number;
}

export interface TCodeAgentAttachmentPreviewSourceParams extends TCodeAgentSessionTarget {
  ref: string;
  target?: ConversationRowTarget;
  attachmentIndex?: number;
}

/** host scope 内部 transport 控制面；connectionId 只能经 trusted carrier 注入。 */
export interface TCodeAgentConnectionFlowParams extends TCodeAgentWorkspaceTarget {
  state: V4ConnectionFlowState;
}

/** sessions-index：workspace 级列表订阅（无 sessionId 维度）。 */
export interface TCodeAgentSessionsIndexSubscribeParams extends TCodeAgentWorkspaceTarget {
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
  /**
   * 订阅者作用域后缀：CLI 侧重订阅替换按 (connectionId, topic) 判定，
   * host 进程内多个独立消费者（renderer 侧栏 / task-index syncer）订阅同一 topic 时
   * 必须用不同 connectionId，否则互相替换对方的订阅代际。缺省共享 host 连接 id。
   */
  subscriberScope?: string;
  /**
   * task-list 等被动观察者必须使用 existing-only；runtime 不存在时返回稳定 unavailable，
   * 禁止为了建立列表订阅而启动 Agent。缺省保持显式会话入口的旧行为。
   */
  runtimePolicy?: TCodeAgentRuntimePolicy;
}

/** workspace-config：workspace 级配置目录订阅（config options + slash 目录）。 */
export interface TCodeAgentWorkspaceConfigSubscribeParams extends TCodeAgentWorkspaceTarget {
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
  subscriberScope?: string;
  runtimePolicy?: TCodeAgentRuntimePolicy;
}

export type TCodeAgentServiceEvent =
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

export interface TCodeAgentAppRuntimePreferences {
  askUserQuestionAutoResolutionEnabled: boolean;
  modelIoFullRetentionEnabled?: boolean;
  pluginAutoRecommendationEnabled?: boolean;
}

export interface TCodeAgentLocalRuntimeChildProcesses {
  pid: number;
  provider: string;
  workspacePath: string;
  lane?: string;
  children: TCodeProcessChildProcess[];
}

export interface TCodeAgentStorageStartupSnapshot {
  generation: number;
  state: TCodeStorageStartupState | null;
}

export interface ITCodeAgentService {
  /** 在当前目标Host用户域批准精确MCP声明；不会代替Hook批准或隐式连接。 */
  setWorkspaceMcpTrust(params: WorkspaceMcpTrustDecision): Promise<TCodeWorkspaceMcpTrustResult>;
  /** 控制面不需要账号或模型，且不发送普通协议请求。 */
  prepareStorage(params: TCodeAgentWorkspaceTarget): Promise<void>;
  getStorageStartupState(
    params: TCodeAgentWorkspaceTarget,
  ): Promise<TCodeAgentStorageStartupSnapshot | null>;
  onDynamicStorageStartupState(
    params: TCodeAgentWorkspaceTarget,
  ): Event<TCodeAgentStorageStartupSnapshot>;
  initialize(params: TCodeAgentWorkspaceTarget): Promise<TCodeAgentInitializeResult>;
  /**
   * 同步 App 全局运行时偏好到所有已活动 workspace；不得为此启动空闲 Agent。
   */
  syncAppRuntimePreferences(preferences: TCodeAgentAppRuntimePreferences): Promise<void>;
  /**
   * 动态工作流用户选择变化的信号（docs/dynamic-workflow/launch.md「The user's choice」）：Host 重新计算
   * 生效模式并串行重发 workspace/updateDynamicWorkflowPolicy。有本机设置权威的 Host 以设置文件为准；
   * desktop-attached remote Host 以传入值为准（缺席 = 跟随服务端）。不得为此启动空闲 Agent。
   */
  syncDynamicWorkflowUserMode(params: { mode?: DynamicWorkflowMode }): Promise<void>;
  /** 工作流能力与个人选择的权威快照，不读取官方套餐。 */
  getDynamicWorkflowClientConfig(options?: {
    forceRefresh?: boolean;
  }): Promise<DynamicWorkflowClientConfig>;
  getWorkspaceRuntimeIdentity(
    params: TCodeAgentWorkspaceTarget,
  ): Promise<TCodeAgentWorkspaceRuntimeIdentity>;
  createSession(params: TCodeAgentCreateSessionParams): Promise<TCodeSessionStateSnapshot>;
  resumeSession(params: TCodeAgentResumeSessionParams): Promise<TCodeSessionStateSnapshot>;
  listSessions(params: TCodeAgentListSessionsParams): Promise<TCodeSessionInfo[]>;
  listSessionSubagents(
    params: TCodeAgentListSessionSubagentsParams,
  ): Promise<TCodeSessionSubagentsResult>;
  getAppUsageStats(params: TCodeAgentAppUsageParams): Promise<AppUsageSnapshot>;
  previewSessionDeletion?(params: V4SessionDeletionParams): Promise<V4SessionDeletionPreview>;
  /** 批量预检：按实际 CLI 同源合并，组内按协议上限分片，结果按 items 顺序逐项返回。 */
  previewSessionDeletions?(
    params: V4SessionDeletionPreviewBatchParams,
  ): Promise<V4SessionDeletionPreviewBatchResult>;
  executeSessionDeletion?(params: V4SessionDeletionExecuteParams): Promise<V4SessionDeletionResult>;
  /** 只读测量本机会话文件，复用现有进程或管理面，不拉起项目 Agent。 */
  measureSessionData?(params: V4SessionDataParams): Promise<V4SessionDataMeasureResult>;
  /** 仅本机；由持有运行态的进程执行永久清理，运行中或被引用的会话保留。 */
  purgeSessionData?(
    params: V4SessionDataParams & { workspace: TCodeAgentWorkspaceTarget },
  ): Promise<V4SessionDataPurgeResult>;
  /** 该 workspace 的 CLI 是否在 runtime/capabilities 中声明 worktreeCwd（只供 Host 进程内调用）。 */
  supportsWorktreeCwd?(target: TCodeAgentWorkspaceTarget): Promise<boolean>;
  /** 该 workspace 的 CLI 是否在 runtime/capabilities 中声明 extensionInputSource（只供 Host 进程内调用）。 */
  supportsExtensionInputSource?(target: TCodeAgentWorkspaceTarget): Promise<boolean>;
  /** 该 workspace 的 CLI 是否在 runtime/capabilities 中声明 conversationQuoteComment。 */
  supportsConversationQuoteComment?(target: TCodeAgentWorkspaceTarget): Promise<boolean>;
  getTaskTokenUsage(params: TCodeAgentTaskTokenUsageParams): Promise<TCodeTaskTokenUsageResult>;
  readSession(params: TCodeAgentReadSessionParams): Promise<TCodeSessionStateSnapshot>;
  readSessionMessages(
    params: TCodeAgentReadSessionMessagesParams,
  ): Promise<TCodeMessageWithParts[]>;
  readSessionDebug(params: TCodeAgentSessionTarget): Promise<SessionDebugSnapshot>;
  readSessionEvents(params: TCodeAgentReadSessionEventsParams): Promise<TCodeSessionEvent[]>;
  readWorkspacePresentation(
    params: TCodeAgentReadWorkspacePresentationParams,
  ): Promise<TCodeWorkspacePresentation>;
  /** 无 task/session 的 Settings 预信任；Agent 会重新发现并校验 canonical snapshot。 */
  grantWorkspaceHookTrust(
    params: TCodeAgentGrantWorkspaceHookTrustParams,
  ): Promise<TCodeWorkspaceHookTrustGrantResult>;
  listMcpServerStatuses(params: TCodeAgentListMcpServerStatusesParams): Promise<TCodeMcpListResult>;
  listPlugins(params: TCodeAgentPluginViewParams): Promise<TCodePluginsListResult>;
  /**
   * Plugin 对话引用 catalog：session-scoped 只读投影。
   * 走 workspace 级 agent client（session 记录只存在于该进程），不走独立插件管理进程。
   */
  getPluginReferenceCatalog(
    params: TCodeAgentPluginReferenceCatalogParams,
  ): Promise<TCodePluginsReferenceCatalogResult>;
  /** Composer Skill 引用 catalog；带 sessionId 时读取该 runtime 的冻结快照。 */
  getSkillReferenceCatalog(
    params: TCodeAgentSkillReferenceCatalogParams,
  ): Promise<TCodeSkillsReferenceCatalogResult>;
  /** 插件 UI：读取插件 MCP 的 `ui://` 资源；走 session 所在 workspace agent 进程。 */
  openMcpUiInstance(
    params: import("../plugin-ui-bridge/contract.js").PluginUiPrepareSandboxParams & {
      accountContext?: string;
    },
  ): Promise<import("@tcode/shared/mcp-apps").McpAppInstance>;
  validateMcpUiInstance(
    params: import("../plugin-ui-bridge/contract.js").PluginUiPluginScope,
  ): Promise<void>;
  recycleMcpUiInstance(
    params: import("../plugin-ui-bridge/contract.js").PluginUiPluginScope,
  ): Promise<boolean>;
  closeMcpUiInstance(
    params: import("../plugin-ui-bridge/contract.js").PluginUiPluginScope,
  ): Promise<void>;
  readMcpResource(params: TCodeAgentReadMcpResourceParams): Promise<TCodeMcpReadResourceResult>;
  /** 插件 UI：UI 发起的工具调用；复用既有权限审批，不产生 transcript row。 */
  sampleMcpApp(
    params: import("../plugin-ui-bridge/samplingContract.js").PluginUiSamplingParams,
  ): Promise<import("@tcode/shared/mcp-apps").McpAppsSamplingResult>;
  cancelMcpAppSampling(
    params: import("../plugin-ui-bridge/samplingContract.js").PluginUiCancelSamplingParams,
  ): Promise<{ cancelled: boolean }>;
  callMcpToolForUi(params: TCodeAgentCallMcpToolForUiParams): Promise<TCodeMcpUiCallToolResult>;
  /** 插件 UI 取消带 callId 的进行中 UI 工具调用；agent 侧 abort 到 MCP client。 */
  cancelMcpToolCallForUi(
    params: TCodeAgentCancelMcpToolCallForUiParams,
  ): Promise<TCodeMcpUiCancelCallResult>;
  /** 插件 UI 页面发起的 `resources/read`，agent 侧限同插件服务器、8 MiB、mimeType 白名单。 */
  readMcpResourceForUi(
    params: TCodeAgentReadMcpResourceForUiParams,
  ): Promise<TCodeMcpUiReadResourceResult>;
  /** 插件 UI 页面发起的 resources/list、resources/templates/list、subscribe、unsubscribe 代理。 */
  listMcpResourcesForUi(
    params: TCodeAgentListMcpResourcesForUiParams,
  ): Promise<TCodeMcpUiListResourcesResult>;
  listMcpResourceTemplatesForUi(
    params: TCodeAgentListMcpResourcesForUiParams,
  ): Promise<TCodeMcpUiListResourceTemplatesResult>;
  subscribeMcpResourceForUi(params: TCodeAgentMcpResourceSubscriptionForUiParams): Promise<void>;
  unsubscribeMcpResourceForUi(params: TCodeAgentMcpResourceSubscriptionForUiParams): Promise<void>;
  /** App-Provided Tools：页面工具登记 / 注销与模型调用的认领 / 回传（信箱投递走 v4 live 增量）。 */
  registerAppToolsForUi(
    params: TCodeAgentRegisterAppToolsForUiParams,
  ): Promise<TCodeMcpUiRegisterAppToolsResult>;
  unregisterAppToolsForUi(
    params: TCodeAgentAppToolInstanceForUiParams,
  ): Promise<TCodeMcpUiUnregisterAppToolsResult>;
  claimAppToolCallForUi(
    params: TCodeAgentAppToolCallForUiParams,
  ): Promise<TCodeMcpUiAppToolAcceptedResult>;
  resolveAppToolCallForUi(
    params: TCodeAgentResolveAppToolCallForUiParams,
  ): Promise<TCodeMcpUiAppToolAcceptedResult>;
  /** 默认返回已启用面板；管理页可只读查询禁用插件的真实声明，不启动其运行时。 */
  listPluginUiSurfaces(
    params: TCodeAgentWorkspaceTarget & { includeDisabled?: boolean },
  ): Promise<TCodePluginsListUiSurfacesResult>;
  // 已保存工作流的 GUI 中枢：workspace 级、无会话，每次调用现扫 `<cwd>/.tcode/workflows/`。
  // 全局档传 `scope: "global"`：带 workspace 就用它当载体，不带则由 services 层自选本机载体运行时。
  listSavedWorkflows(params: TCodeAgentListSavedWorkflowsParams): Promise<TCodeWorkflowsListResult>;
  getSavedWorkflow(params: TCodeAgentGetSavedWorkflowParams): Promise<TCodeWorkflowsGetResult>;
  updateSavedWorkflowMeta(
    params: TCodeAgentUpdateSavedWorkflowMetaParams,
  ): Promise<TCodeWorkflowsUpdateMetaResult>;
  deleteSavedWorkflow(
    params: TCodeAgentDeleteSavedWorkflowParams,
  ): Promise<TCodeWorkflowsDeleteResult>;
  listSavedWorkflowRuns(
    params: TCodeAgentListSavedWorkflowRunsParams,
  ): Promise<TCodeWorkflowsRunsResult>;
  // 在项目档 / 全局档之间移动同名文件：
  // `workspace` 是载体（移到项目传目标项目、移到全局传源项目），`to` 是落点档；不覆盖已存在的目标。
  moveSavedWorkflow(params: TCodeAgentMoveSavedWorkflowParams): Promise<TCodeWorkflowsMoveResult>;
  // 完成卡的「直接保存」（docs/dynamic-workflow/transcript-and-notifications.md）：按 runId 从
  // journal 取这次 run 实际跑过的脚本落盘，不经模型回合。两者都必带 workspace（journal 在那里）。
  saveSavedWorkflowFromRun(
    params: TCodeAgentSaveSavedWorkflowFromRunParams,
  ): Promise<TCodeWorkflowsSaveResult>;
  /** 这次 run 对应哪个已保存工作流（推导，不记忆）；顺带回 run 的实参供「再次运行」预填。 */
  findSavedWorkflowForRun(
    params: TCodeAgentFindSavedWorkflowForRunParams,
  ): Promise<TCodeWorkflowsForRunResult>;
  resolveSuggestedPluginReference(
    params: TCodeAgentResolveSuggestedPluginReferenceParams,
  ): Promise<import("@tcode/shared").TCodePluginsResolveSuggestedReferenceResult>;
  /** 推荐项 Plugin 首次本地检查缺失后的 operation-scoped 刷新进度。 */
  onDynamicPluginOperationProgress(
    operationId: string,
  ): Event<TCodePluginOperationProgressNotification>;
  getPluginsOverview(params: TCodeAgentPluginViewParams): Promise<TCodePluginsOverviewResult>;
  /**
   * 资源管理器：枚举本 Host 内全部本地 Agent 进程（含 plugin / mcp-status 泳道），
   * 并向每个存活 runtime 请求 `process/childProcesses`；单个 runtime 失败只让它的 children 为空。
   */
  collectLocalRuntimeChildProcesses(
    signal?: AbortSignal,
  ): Promise<TCodeAgentLocalRuntimeChildProcesses[]>;
  /** 窗口插件包事务暂停或恢复共享 node_repl；保留 Agent 和其他 MCP。 */
  setComputerUseRuntimeMaintenance(paused: boolean): Promise<void>;
  addPluginMarketplace(
    params: TCodeAgentAddPluginMarketplaceParams,
  ): Promise<TCodePluginsMarketplaceMutationResult>;
  removePluginMarketplace(
    params: TCodeAgentRemovePluginMarketplaceParams,
  ): Promise<TCodePluginsMarketplaceMutationResult>;
  updatePluginMarketplace(
    params: TCodeAgentUpdatePluginMarketplaceParams,
  ): Promise<TCodePluginsMarketplaceMutationResult>;
  installPlugin(params: TCodeAgentInstallPluginParams): Promise<TCodePluginsInstallResult>;
  cancelPluginOperation(
    params: TCodeAgentCancelPluginOperationParams,
  ): Promise<TCodePluginsCancelOperationResult>;
  uninstallPlugin(params: TCodeAgentUninstallPluginParams): Promise<TCodePluginsUninstallResult>;
  updatePlugin(params: TCodeAgentUpdatePluginParams): Promise<TCodePluginsInstallResult>;
  restoreBuiltinPlugin(
    params: TCodeAgentRestoreBuiltinPluginParams,
  ): Promise<TCodePluginsRestoreBuiltinResult>;
  configurePlugin(params: TCodeAgentConfigurePluginParams): Promise<TCodePluginsConfigureResult>;
  resetPluginConfig(
    params: TCodeAgentResetPluginConfigParams,
  ): Promise<TCodePluginsConfigureResult>;
  validatePlugin(params: TCodeAgentValidatePluginParams): Promise<TCodePluginsValidateResult>;
  describePlugin(params: TCodeAgentDescribePluginParams): Promise<TCodePluginsDescribeResult>;
  setPluginEnabled(params: TCodeAgentSetPluginEnabledParams): Promise<TCodePluginsSetEnabledResult>;
  setWorkspacePluginTrust(
    params: TCodeAgentSetWorkspacePluginTrustParams,
  ): Promise<TCodePluginsWorkspaceTrustResult>;
  // ---- 定时任务(automation)管理 ----
  listAutomations(params: TCodeAgentWorkspaceTarget): Promise<TCodeAutomation[]>;
  listAllAutomations(): Promise<TCodeAutomation[]>;
  createAutomation(params: TCodeAgentCreateAutomationParams): Promise<TCodeAutomation>;
  updateAutomation(params: TCodeAgentUpdateAutomationParams): Promise<TCodeAutomation | null>;
  deleteAutomation(params: TCodeAgentAutomationIdParams): Promise<void>;
  setAutomationEnabled(params: TCodeAgentSetAutomationEnabledParams): Promise<void>;
  restartAutomation(params: TCodeAgentAutomationIdParams): Promise<void>;
  runAutomationNow(params: TCodeAgentAutomationIdParams): Promise<TCodeAgentRunAutomationNowResult>;
  listAutomationRuns(params: TCodeAgentAutomationIdParams): Promise<TCodeAutomationRun[]>;
  deleteAutomationRun(params: TCodeAgentDeleteAutomationRunParams): Promise<void>;
  generateWorkspaceText(
    params: TCodeAgentGenerateWorkspaceTextParams,
  ): Promise<TCodeWorkspaceGenerateTextResult>;
  /**
   * 取消一次 workspace 模型文本生成。控制面 best-effort：目标 workspace 没有活跃 Agent
   * 进程时直接返回 `cancelled: false`，不为了发一条取消把进程拉起来。
   */
  cancelWorkspaceGenerateText(
    params: TCodeAgentCancelWorkspaceGenerateTextParams,
  ): Promise<TCodeWorkspaceCancelGenerateTextResult>;
  testModelConnectivity(
    params: TCodeAgentTestModelConnectivityParams,
  ): Promise<TCodeProviderTestModelConnectivityResult>;
  /**
   * @deprecated：send 主路径已收敛 v4 sendText 命令。仅剩两个消费点——
   * adapter 带附件输入回退（待附件命令面落地后移除）与 tcodeSessionService
   * pass-through；新代码禁止回用。
   */
  sendPrompt(params: TCodeAgentSendPromptParams): Promise<TCodeSessionSendResult>;
  compactSession(params: TCodeAgentCompactParams): Promise<TCodeSessionCompactResult>;
  goalSession(params: TCodeAgentGoalParams): Promise<TCodeSessionGoalResult>;
  closeSession(
    params: TCodeAgentSessionTarget & { expectedPersistence?: "deferred" | "immediate" },
  ): Promise<boolean>;
  /** 请求全部存活的 CLI 进程卸载 cwd 位于 directory 内的驻留会话；只使用已存在的进程。 */
  releaseSessionsUnderDirectory?(params: {
    directory: string;
  }): Promise<{ released: string[]; busy: string[] }>;
  /** 按 commandId 查询 CLI 对一条命令的裁决；CLI 没有记录时返回 "unknown"。 */
  queryCommandResult?(
    params: TCodeAgentWorkspaceTarget & { key: CommandKey },
  ): Promise<CommandAck | "unknown">;
  setModel(params: TCodeAgentSetModelParams): Promise<TCodeSessionStateSnapshot>;
  setThoughtLevel(params: TCodeAgentSetThoughtLevelParams): Promise<TCodeSessionStateSnapshot>;
  setMode(params: TCodeAgentSetModeParams): Promise<TCodeSessionStateSnapshot>;
  respondSessionRuntimePreferences(
    params: TCodeAgentRespondSessionRuntimePreferencesParams,
  ): Promise<void>;
  onDynamicSessionRuntimePreferencesRequest(): Event<TCodeAgentSessionRuntimePreferencesRequest>;
  /**
   * CLI 进程级资源样本，带 services 打的 lane 标签（CLI 自己不知道 lane）。
   * 使用 dynamic event 避免 RPC 服务在无人订阅时缓冲周期事件；
   * 该事件不属于 session/conversation continuous 或 replayable 状态。
   */
  onDynamicProcessResourceSample(): Event<AgentLaneResourceSample>;
  /** 插件启动超时的工作区提示；订阅时补投当前进程的降级事实。 */
  onDynamicPluginStartupDegraded(params: TCodeAgentWorkspaceTarget): Event<void>;
  /** MCP 进程生命周期与低频内存事件，仅供可信 Host relay 上报 ARMS。 */
  onDynamicMcpTelemetry(): Event<TCodeMcpTelemetryEvent>;
  /** MCP 进程树资源事实，只供可信 Host 汇总上报。 */
  onDynamicMcpResourceSamples(): Event<TCodeMcpResourceSample[]>;
  /** Bash 完成事实，仅可信 Host 资源旁路订阅。 */
  onDynamicToolExecResource(): Event<TCodeToolExecResource>;
  /**
   * @deprecated 旧协议订阅面（session/subscribe + session/event + state.updated）。
   * task-index syncer 已迁 v4 sessions-index/workspace-config 帧；
   * 仅剩 tcodeTaskServiceAdapter.onDynamicTaskEvent（replayable 读路径）消费。
   * 写路径已收敛 v4 命令面；本订阅是读路径投影源。
   */
  onDynamicSessionEvent(params: TCodeAgentSessionSubscribeParams): Event<TCodeAgentServiceEvent>;
  // ── v4 conversation 通道（竖切）──
  /** RPC attachment 建立后先读取 host 可信 hello。 */
  helloConversationV4(): Promise<HelloMessage>;
  /** hello 校验后回送 clientHello；metadata 不能覆盖 connection mode/profile。 */
  initializeConversationV4(clientHello: ClientHello): Promise<void>;
  /** 仅供 trusted host relay/facade；terminal RPC caller 必须被 connection scope 拒绝。 */
  setConnectionFlowStateV4(params: TCodeAgentConnectionFlowParams): Promise<void>;
  subscribeConversationV4(
    params: TCodeAgentConversationSubscribeParams,
  ): Promise<V4ConversationSubscribeResult>;
  resyncConversationV4(
    params: TCodeAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeConversationV4(params: TCodeAgentConversationUnsubscribeParams): Promise<void>;
  /** rows/range 行分页 query（loadOlder 游标向上补历史）。 */
  conversationRowsRangeV4(
    params: TCodeAgentConversationRowsRangeParams,
  ): Promise<V4ConversationRowsRangeResult>;
  conversationPlansV4(
    params: TCodeAgentConversationPlansParams,
  ): Promise<V4ConversationPlansResult>;
  /** workflow run 事件日志分页；与 plans 同族（只读、无状态、超时重发安全）。 */
  conversationWorkflowRunEventsV4(
    params: TCodeAgentConversationWorkflowRunEventsParams,
  ): Promise<V4ConversationWorkflowRunEventsResult>;
  /** workflow run 枚举；journal-backed 的重启后发现面。 */
  conversationWorkflowRunsV4(
    params: TCodeAgentConversationWorkflowRunsParams,
  ): Promise<V4ConversationWorkflowRunsResult>;
  /** workflow run 的用户面产物清单；与 plans 同族（只读、无状态、超时重发安全）。 */
  conversationWorkflowRunArtifactsV4(
    params: TCodeAgentConversationWorkflowRunArtifactsParams,
  ): Promise<V4ConversationWorkflowRunArtifactsResult>;
  /** 预置看板的条目分页；hook 以 itemCount 变化为信号增量拉取。 */
  conversationWorkflowRunArtifactDataV4(
    params: TCodeAgentConversationWorkflowRunArtifactDataParams,
  ): Promise<V4ConversationWorkflowRunArtifactDataResult>;
  /** 内容产物的字节，一次一块；授权在 CLI 侧（journal 行才是取字节的依据）。 */
  conversationWorkflowRunArtifactReadV4(
    params: TCodeAgentConversationWorkflowRunArtifactReadParams,
  ): Promise<V4ConversationWorkflowRunArtifactReadResult>;
  /** dwf 工作区 transcript 的清单。 */
  conversationWorkflowRunWorkspaceV4(
    params: TCodeAgentConversationWorkflowRunWorkspaceParams,
  ): Promise<V4ConversationWorkflowRunWorkspaceResult>;
  /** 一个工作区节点的有界正文。 */
  conversationWorkflowRunNodeResultV4(
    params: TCodeAgentConversationWorkflowRunNodeResultParams,
  ): Promise<V4ConversationWorkflowRunNodeResultResult>;
  backgroundBashOutputV4(
    params: TCodeAgentBackgroundBashOutputParams,
  ): Promise<BackgroundBashOutputResult>;
  conversationFileChangesV4(
    params: TCodeAgentConversationFileChangesParams,
  ): Promise<V4ConversationFileChangesResult>;
  conversationFileRewindPreviewV4(
    params: TCodeAgentConversationFileRewindPreviewParams,
  ): Promise<V4ConversationFileRewindPreviewResult>;
  sendConversationCommandV4(params: TCodeAgentConversationCommandParams): Promise<CommandAck>;
  queryConversationCommandsV4(params: TCodeAgentCommandsQueryParams): Promise<CommandsQueryResult>;
  attachmentBeginV4(params: TCodeAgentAttachmentBeginParams): Promise<V4AttachmentBeginResult>;
  attachmentChunkV4(params: TCodeAgentAttachmentChunkParams): Promise<V4AttachmentChunkResult>;
  attachmentCommitV4(params: TCodeAgentAttachmentTerminalParams): Promise<V4AttachmentCommitResult>;
  attachmentAbortV4(params: TCodeAgentAttachmentTerminalParams): Promise<void>;
  /** Desktop local 已发送视频 source query；远端与 Web 返回 chunked。 */
  attachmentPreviewSourceV4(
    params: TCodeAgentAttachmentPreviewSourceParams,
  ): Promise<V4AttachmentPreviewSourceResult>;
  /** 已发送 image/video 只读分块查询；connection scope 注入可信 workspace 连接。 */
  attachmentReadV4(params: TCodeAgentAttachmentReadParams): Promise<V4AttachmentReadResult>;
  /** Share 读取 userInput 附件，允许 text/plain 等非媒体类型。 */
  conversationAttachmentReadV4(
    params: TCodeAgentConversationAttachmentReadParams,
  ): Promise<V4ConversationAttachmentReadResult>;
  /** Share 选择阶段只读 userInput 附件元数据，不读取完整内容。 */
  conversationAttachmentStatV4(
    params: TCodeAgentConversationAttachmentStatParams,
  ): Promise<V4ConversationAttachmentStatResult>;
  /** workspace 级下行帧流（v4/conversation/frame），renderer 侧按 topic 自行路由。 */
  onDynamicConversationFrame(
    params: TCodeAgentWorkspaceTarget,
  ): Event<ConversationTopicWireCandidate>;
  /** workspace 级 live telemetry 事实；connection facade 仅向可信 desktop-continuous 下游暴露。 */
  onDynamicLocalTtftFacts(
    params: TCodeAgentWorkspaceTarget,
  ): Event<import("@tcode/shared").LocalTtftFacts>;
  onDynamicConversationTelemetryFact(
    params: TCodeAgentWorkspaceTarget,
  ): Event<ConversationTelemetryFact>;
  getContextComposition?(
    params: TCodeAgentContextCompositionParams,
  ): Promise<ContextComposition | null>;
  getPluginMentionItems?(
    params: TCodeAgentPluginMentionItemsParams,
  ): Promise<TCodeAgentPluginMentionItemsResult>;
  onDynamicContextCompositionChanged?(
    target: TCodeAgentWorkspaceTarget,
  ): Event<ContextCompositionChangedEvent>;
  onDynamicModelRequestMetrics?(target: TCodeAgentWorkspaceTarget): Event<ModelRequestMetricsFact>;
  /** 当前窗口全部本地 live task 的 CUA 权限观察；历史、远程与 replayable 不在此事件面。 */
  onDynamicCuaPermissionObservation(): Event<TCodeAgentCuaPermissionObservation>;
  // ── sessions-index 通道（列表活性）──
  subscribeSessionsIndexV4(
    params: TCodeAgentSessionsIndexSubscribeParams,
  ): Promise<V4SessionsIndexSubscribeResult>;
  resyncSessionsIndexV4(
    params: TCodeAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeSessionsIndexV4(params: TCodeAgentConversationUnsubscribeParams): Promise<void>;
  /** workspace 级 sessions-index 下行帧流（与 conversation 同一通知，按 topic 前缀分流）。 */
  onDynamicSessionsIndexFrame(
    params: TCodeAgentWorkspaceTarget,
  ): Event<SessionsIndexTopicWireCandidate>;
  // ── workspace-config 通道（配置目录活性；task-index syncer 消费）──
  subscribeWorkspaceConfigV4(
    params: TCodeAgentWorkspaceConfigSubscribeParams,
  ): Promise<V4WorkspaceConfigSubscribeResult>;
  resyncWorkspaceConfigV4(
    params: TCodeAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeWorkspaceConfigV4(params: TCodeAgentConversationUnsubscribeParams): Promise<void>;
  /** workspace 级 workspace-config 下行帧流（与 conversation 同一通知，按 topic 前缀分流）。 */
  onDynamicWorkspaceConfigFrame(
    params: TCodeAgentWorkspaceTarget,
  ): Event<WorkspaceConfigTopicWireCandidate>;
  /**
   * （CLI 重连重订）：agent 进程换代通知（超时回收/崩溃后重新拉起）。
   * v4 订阅活在 CLI 进程内存，进程换代即失效；订阅方（task-index syncer 等）
   * 收到后必须对该 workspaceKey 重发 subscribe，否则帧流静默中断。
   */
  onAgentRuntimeRestarted(listener: (event: { workspaceKey: string }) => void): IDisposable;
  /**
   * Agent client 在 service 内完成登记后发布 available，当前 client 关闭后发布 unavailable。
   * 这是被动 observer attach/detach 的唯一生命周期信号，不表达用户使用租约。
   */
  onAgentRuntimeLifecycle?: (
    listener: (event: TCodeAgentRuntimeLifecycleEvent) => void,
  ) => IDisposable;
  /** 当前 runtime 进程意外退出；界面据此提示原因并提供重新连接。 */
  onAgentRuntimeExited?: (listener: (event: TCodeAgentRuntimeExitedEvent) => void) => IDisposable;
  /** 当前 desktop-local CUA turn 是否仍在执行，用于 Helper recovery 避免中途回收 Agent。 */
  hasActiveCuaOperationTurn(): boolean;
  disposeWorkspace(params: TCodeAgentWorkspaceTarget): Promise<void>;
  disposeAll(): void;
}

export const ITCodeAgentService = createServiceDescriptor<ITCodeAgentService>(
  ServiceChannels.TCodeAgent,
);
import type { WorkspaceMcpTrustDecision, TCodeWorkspaceMcpTrustResult } from "@tcode/shared";
