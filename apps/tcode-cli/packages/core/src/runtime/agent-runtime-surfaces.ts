import type { ModelFallbackRef } from "@tcode/shared";
import type {
  BackgroundTaskCancelResult,
  CollaborationMode,
  MessageId,
  Model,
  ModelSelection,
  ModelSelectionOrigin,
  PendingInputEditLock,
  PermissionBrokerRequest,
  SessionEvent,
  SessionId,
  SessionProjection,
  TraceContext,
  TurnId,
  TurnSteerInput,
  TurnSteerResult,
} from "./deps.js";
import type {
  AcquireForegroundPromotionLeaseResult,
  ConversationRewindResult,
  EditPendingInputOptions,
  EditPendingInputResult,
  ForegroundPromotionLeaseMode,
  LockPendingInputEditResult,
  WorkspaceFileRewindApplyResult,
  WorkspaceFileRewindPreview,
} from "./types.js";
import type {
  RuntimeBackgroundStopOptions,
  RuntimeBackgroundStopResult,
} from "./methods/background.js";
import type { ChildClientPortsContext, ClientFacingPorts } from "./helpers/child-client-ports.js";
import type { DynamicWorkflowActivationSource } from "./methods/dynamic-workflow-activation.js";
import type { StartSavedWorkflowRunResult } from "./methods/dynamic-workflow-run-start.js";
import type {
  AmendWorkflowRunSettingsInput,
  AmendWorkflowRunSettingsResult,
} from "./methods/dynamic-workflow-run-settings.js";

/** AgentRuntime 队列、编辑锁、组成订阅与扩展协调能力接口，随主接口声明合并暴露。 */
export interface AgentRuntimeQueueAndControlSurface {
  acquireForegroundPromotionLease(options: {
    leaseId: string;
    mode: ForegroundPromotionLeaseMode;
    promotedInputId: string;
  }): AcquireForegroundPromotionLeaseResult;
  releaseForegroundPromotionLease(leaseId: string): boolean;
  enqueueDeferredInput(input: string | TurnSteerInput): Promise<TurnSteerResult>;
  steerTurn(input: string | TurnSteerInput): Promise<TurnSteerResult>;
  removePendingInputById(options: {
    pendingInputId: string;
    reason: "user_removed" | "promoted";
    reservationId?: string;
    traceContext?: TraceContext;
  }): Promise<boolean>;
  reservePendingInputById(options: {
    pendingInputId: string;
    reservationId: string;
    traceContext?: TraceContext;
  }): Promise<boolean>;
  markPendingInputPromoting(options: {
    pendingInputId: string;
    reservationId: string;
    traceContext?: TraceContext;
  }): Promise<boolean>;
  releasePendingInputReservation(options: {
    pendingInputId: string;
    reservationId: string;
    traceContext?: TraceContext;
  }): Promise<boolean>;
  editPendingInputById(
    options: EditPendingInputOptions & { traceContext?: TraceContext },
  ): Promise<EditPendingInputResult>;
  lockPendingInputEdit(options: {
    pendingInputId: string;
    editLock: PendingInputEditLock;
    traceContext?: TraceContext;
  }): Promise<LockPendingInputEditResult>;
  releasePendingInputEdit(options: {
    pendingInputId: string;
    traceContext?: TraceContext;
  }): Promise<boolean>;
  getPendingInputEditLock(pendingInputId: string): PendingInputEditLock | undefined;
  reorderPendingInput(options: {
    pendingInputId: string;
    beforePendingInputId: string | null;
    traceContext?: TraceContext;
  }): Promise<boolean>;
  clearAllPendingInputs(traceContext: TraceContext): Promise<number>;
  setQueueAutoDrain(options: { autoDrain: boolean; traceContext?: TraceContext }): Promise<void>;
  completeExternalQueueDrain(): void;
  setFollowupMode(options: { mode: "queue" | "guide"; traceContext?: TraceContext }): Promise<void>;
  setModelFallbackChain(chain: readonly ModelFallbackRef[]): void;
  emitModelSelected(options: {
    modelSelection: ModelSelection;
    model?: Model;
    effectiveReasoningLevel?: string;
    previousModelSelection?: ModelSelection | null;
    origin?: ModelSelectionOrigin;
    supportedThoughtLevels?: readonly string[];
    traceContext?: TraceContext;
  }): Promise<void>;
  emitModeChanged(options: {
    mode: CollaborationMode;
    previousMode: CollaborationMode;
    traceContext: TraceContext;
  }): Promise<void>;
  getContextComposition(
    input?: import("./context-composition/query.js").ContextCompositionQuery,
  ): Promise<import("./context-composition/state.js").ContextCompositionMeasurement | null>;
  subscribeContextCompositionChanged(
    listener: import("./context-composition/state.js").ContextCompositionChangeListener,
  ): () => void;
  markContextCompositionChanged(): void;
  appendEvent(event: SessionEvent, traceContext: TraceContext): Promise<void>;
  getSessionEventStore(): import("./deps.js").SessionEventStorePort;
  notifyExternalChildSessionEvent(input: {
    childSessionId: SessionId;
    event: SessionEvent;
    traceContext?: TraceContext;
    interactionOrigin?: ChildClientPortsContext;
  }): Promise<void>;
  createChildClientPorts(context: ChildClientPortsContext): ClientFacingPorts;
  activateDynamicWorkflowTools(input: {
    source: DynamicWorkflowActivationSource;
    traceContext?: TraceContext;
  }): Promise<boolean>;
  trackResumedDynamicWorkflowRun(input: {
    runId: string;
    toolCallId?: string;
    name?: string;
    traceContext?: TraceContext;
  }): Promise<void>;
  startSavedWorkflowRun(input: {
    name: string;
    scope?: import("./deps.js").SavedWorkflowScope;
    args?: Record<string, unknown>;
    traceContext?: TraceContext;
  }): Promise<StartSavedWorkflowRunResult>;
  amendWorkflowRunSettings(
    input: AmendWorkflowRunSettingsInput,
  ): Promise<AmendWorkflowRunSettingsResult>;
  getPendingPermissionRequests(): PermissionBrokerRequest[];
  getProjection(): Promise<SessionProjection>;
  readBackgroundBashOutput(
    workId: string,
    sessionId?: string,
  ): Promise<import("@tcode/shared").BackgroundBashOutputResult>;
  cancelBackgroundTask(
    taskId: string,
    options?: { traceContext?: TraceContext },
  ): Promise<BackgroundTaskCancelResult>;
  stopBackgroundTask(
    taskId: string,
    options: RuntimeBackgroundStopOptions,
  ): Promise<RuntimeBackgroundStopResult>;
  cancelRunningRuntimeBackgroundTasks(input: {
    reason: "subagent_cancelled" | "session_closed";
    traceContext?: TraceContext;
  }): Promise<void>;
  sealBackgroundTaskNotifications(input: {
    reason: "subagent_terminal" | "subagent_cancelled";
    traceContext?: TraceContext;
  }): void;
  rewindConversationToMessage(options: {
    abortSignal?: AbortSignal;
    events: SessionEvent[];
    targetMessageId: MessageId;
    traceContext: TraceContext;
  }): Promise<ConversationRewindResult>;
  previewWorkspaceFileRewind(options?: {
    abortSignal?: AbortSignal;
    targetCheckpointId?: string;
    targetMessageId?: MessageId;
    targetMessageIds?: MessageId[];
    targetTurnId?: TurnId;
    traceContext?: TraceContext;
  }): Promise<WorkspaceFileRewindPreview>;
  applyWorkspaceFileRewind(options?: {
    abortSignal?: AbortSignal;
    targetCheckpointId?: string;
    targetMessageId?: MessageId;
    targetMessageIds?: MessageId[];
    targetTurnId?: TurnId;
    traceContext?: TraceContext;
    commitAfterApply?: () => Promise<void>;
  }): Promise<WorkspaceFileRewindApplyResult>;
}
