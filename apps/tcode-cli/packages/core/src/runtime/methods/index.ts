import { installRuntimeLifecycle } from "./lifecycle.js";
import { installRuntimeExecutionMethods } from "./index-execution.js";
import { grantPermissionMode } from "../permission-full-access.js";
import {
  createChildClientPorts,
  ensureSessionPersistedForExternalActivity,
  getActiveTurnInfo,
  getContextBuilder,
  getMode,
  getPendingPermissionRequests,
  getPlanEnabled,
  getProjectId,
  getProjection,
  getSessionEventStore,
  getSessionId,
  getSessionModelSelection,
  getSessionShellSelection,
  getToolExecutor,
  getToolRegistry,
  getTools,
  getWorkMode,
  initializeSessionShellEnvironmentIfNeeded,
  invalidateToolCache,
  notifyExternalChildSessionEvent,
  setExecutionState,
  setModelFallbackChain,
  setSessionModelSelection,
  setWorkingDirectory,
  subscribeEvents,
  updateConfig,
} from "./config.js";
import {
  markContextCompositionChanged,
  subscribeContextCompositionChanged,
} from "../context-composition/state.js";
import { getContextComposition } from "../context-composition/query.js";
import { recordUserInputAutoResolutionUpdate } from "./interaction-auto-resolution.js";
import { recordDynamicWorkflowRunProgress } from "./dynamic-workflow-run-progress.js";
import { trackResumedDynamicWorkflowRun } from "./dynamic-workflow-run-track.js";
import { startSavedWorkflowRun } from "./dynamic-workflow-run-start.js";
import { amendWorkflowRunSettings } from "./dynamic-workflow-run-settings.js";
import {
  beginActiveTurn,
  clearAllPendingInputs,
  completeExternalQueueDrain,
  createPendingInputId,
  discardHeldPendingInputById,
  discardPendingInput,
  discardPersistedPendingSteerInputs,
  drainPendingInput,
  editPendingInputById,
  emitModeChanged,
  emitModelSelected,
  enqueueDeferredInput,
  fallbackPendingGuidesToQueue,
  finishActiveTurn,
  getPendingInputEditLock,
  hasInlineGuidePendingInput,
  hasPendingInput,
  lockPendingInputEdit,
  markPendingInputPromoting,
  rejectTurnSteer,
  releasePendingInputEdit,
  releasePendingInputReservation,
  removePendingInputById,
  reorderPendingInput,
  reservePendingInputById,
  reserveTurnStart,
  releaseTurnStart,
  setFollowupMode,
  setQueueAutoDrain,
  steerTurn,
} from "./steering.js";
import {
  enqueueBackgroundTaskNotification,
  sealBackgroundTaskNotifications,
} from "./background-notifications.js";
import { drainPendingRuntimeCommandsForActiveLoop } from "./runtime-command-active-loop.js";
import { enqueueSubagentMessage } from "./subagent-messages.js";
import {
  acquireForegroundPromotionLease,
  drainRuntimeCommandQueue,
  enqueueRuntimeCommand,
  getActiveForegroundExecutionId,
  hasActiveOrQueuedTurnWork,
  releaseForegroundPromotionLease,
  stopActiveForegroundExecution,
} from "./runtime-command-queue.js";
import { hasResidencyBlockingWork, trackResidencyBlockingWork } from "./residency.js";
import { createDefaultSubagentPort } from "./subagent.js";
import { ensureContextInitialized, getSkillCatalog } from "./context.js";
import { createContextBuilderFromSnapshot } from "./context.js";
import { loadProjectMemoryRoot } from "./context.js";
import { logMemorySkipped } from "./context.js";
import { injectPluginReferenceReminderFromTurn } from "./plugin-reference.js";
import { initializeMcp, refreshMcpToolsIfChanged } from "./mcp.js";
import { startMcpStartup } from "./mcp.js";
import { discoverSkillsForContext } from "./context.js";
import { createConfigOnlyContextSnapshot } from "./context.js";
import { initializeMessageHistoryFromContext } from "./context.js";
import { extractToolCallsFromResult } from "./context.js";
import { shouldStreamModelText } from "./context.js";
import { runModelTextRequest } from "./model.js";
import { emitModelStreamingEvent } from "./model-streaming-event.js";
import { createModelStatusSink } from "./model-status.js";
import { logModelNetworkStatus } from "./model-status.js";
import { logContextUsageSnapshot } from "./context-usage.js";
import { logModelRequestSteeringContext } from "./context-usage.js";
import { buildModelMessageTailDiagnostics } from "./context-usage.js";
import { buildContextUsageSnapshot } from "./context-usage.js";
import { buildContextUsageBreakdownFromSnapshot } from "./context-usage.js";
import { buildContextUsageCategory } from "./context-usage.js";
import { buildToolUsageDetail } from "./context-usage.js";
import { buildSkillUsageDetails } from "./context-usage.js";
import { buildMessageRoleBreakdown } from "./context-usage.js";
import { estimatedMetric } from "./context-usage.js";
import { estimatedMetricFromKnown } from "./context-usage.js";
import { sumMetrics } from "./context-usage.js";
import { activateDynamicWorkflowTools } from "./dynamic-workflow-activation.js";
import { validatePromptImageAttachments } from "./prompt-image-limit.js";
import { recordExternalUserPrompt } from "./control-only-turn.js";
import { testModelConnectivity } from "./workspace-generate-text.js";
import { maybeStartGoalSummaryTitleGeneration } from "./goal-summary-title.js";
import { maybeStartSessionTitleGenerationFromExternalInput } from "./session-title.js";
import { setCustomSessionTitle } from "./session-title.js";

type AgentRuntimeConstructor = { prototype: object };

export function installAgentRuntimeMethods(ctor: AgentRuntimeConstructor): void {
  const proto = ctor.prototype as Record<string, unknown>;
  proto.updateConfig = updateConfig;
  proto.setExecutionState = setExecutionState;
  proto.grantPermissionMode = grantPermissionMode;
  proto.initializeSessionShellEnvironmentIfNeeded = initializeSessionShellEnvironmentIfNeeded;
  proto.getSessionShellSelection = getSessionShellSelection;
  Object.assign(proto, { getMode, getWorkMode, getPlanEnabled });
  proto.getSessionModelSelection = getSessionModelSelection;
  proto.validatePromptImageAttachments = validatePromptImageAttachments;
  proto.setSessionModelSelection = setSessionModelSelection;
  proto.setModelFallbackChain = setModelFallbackChain;
  proto.getProjectId = getProjectId;
  proto.setWorkingDirectory = setWorkingDirectory;
  proto.ensureSessionPersistedForExternalActivity = ensureSessionPersistedForExternalActivity;
  proto.maybeStartSessionTitleGenerationFromExternalInput =
    maybeStartSessionTitleGenerationFromExternalInput;
  proto.setCustomSessionTitle = setCustomSessionTitle;
  proto.maybeStartGoalSummaryTitleGeneration = maybeStartGoalSummaryTitleGeneration;
  proto.testModelConnectivity = testModelConnectivity;
  proto.recordExternalUserPrompt = recordExternalUserPrompt;
  proto.getActiveTurnInfo = getActiveTurnInfo;
  proto.getTools = getTools;
  proto.invalidateToolCache = invalidateToolCache;
  proto.getToolRegistry = getToolRegistry;
  proto.getToolExecutor = getToolExecutor;
  proto.subscribeEvents = subscribeEvents;
  proto.getContextComposition = getContextComposition;
  proto.subscribeContextCompositionChanged = subscribeContextCompositionChanged;
  proto.markContextCompositionChanged = markContextCompositionChanged;
  proto.getSessionEventStore = getSessionEventStore;
  proto.notifyExternalChildSessionEvent = notifyExternalChildSessionEvent;
  proto.createChildClientPorts = createChildClientPorts;
  proto.getContextBuilder = getContextBuilder;
  proto.getPendingPermissionRequests = getPendingPermissionRequests;
  proto.recordUserInputAutoResolutionUpdate = recordUserInputAutoResolutionUpdate;
  proto.recordDynamicWorkflowRunProgress = recordDynamicWorkflowRunProgress;
  proto.trackResumedDynamicWorkflowRun = trackResumedDynamicWorkflowRun;
  proto.activateDynamicWorkflowTools = activateDynamicWorkflowTools;
  proto.startSavedWorkflowRun = startSavedWorkflowRun;
  proto.amendWorkflowRunSettings = amendWorkflowRunSettings;
  proto.getProjection = getProjection;
  proto.getSessionId = getSessionId;
  proto.enqueueDeferredInput = enqueueDeferredInput;
  proto.steerTurn = steerTurn;
  proto.beginActiveTurn = beginActiveTurn;
  proto.reserveTurnStart = reserveTurnStart;
  proto.releaseTurnStart = releaseTurnStart;
  proto.finishActiveTurn = finishActiveTurn;
  proto.createPendingInputId = createPendingInputId;
  proto.rejectTurnSteer = rejectTurnSteer;
  proto.hasPendingInput = hasPendingInput;
  proto.hasInlineGuidePendingInput = hasInlineGuidePendingInput;
  proto.fallbackPendingGuidesToQueue = fallbackPendingGuidesToQueue;
  proto.drainPendingInput = drainPendingInput;
  proto.enqueueRuntimeCommand = enqueueRuntimeCommand;
  proto.drainRuntimeCommandQueue = drainRuntimeCommandQueue;
  proto.hasActiveOrQueuedTurnWork = hasActiveOrQueuedTurnWork;
  proto.hasResidencyBlockingWork = hasResidencyBlockingWork;
  proto.trackResidencyBlockingWork = trackResidencyBlockingWork;
  installRuntimeLifecycle(proto);
  proto.acquireForegroundPromotionLease = acquireForegroundPromotionLease;
  proto.getActiveForegroundExecutionId = getActiveForegroundExecutionId;
  proto.releaseForegroundPromotionLease = releaseForegroundPromotionLease;
  proto.stopActiveForegroundExecution = stopActiveForegroundExecution;
  proto.enqueueBackgroundTaskNotification = enqueueBackgroundTaskNotification;
  proto.enqueueSubagentMessage = enqueueSubagentMessage;
  proto.drainPendingRuntimeCommandsForActiveLoop = drainPendingRuntimeCommandsForActiveLoop;
  proto.sealBackgroundTaskNotifications = sealBackgroundTaskNotifications;
  proto.discardPendingInput = discardPendingInput;
  proto.removePendingInputById = removePendingInputById;
  proto.reservePendingInputById = reservePendingInputById;
  proto.markPendingInputPromoting = markPendingInputPromoting;
  proto.releasePendingInputReservation = releasePendingInputReservation;
  proto.editPendingInputById = editPendingInputById;
  proto.lockPendingInputEdit = lockPendingInputEdit;
  proto.releasePendingInputEdit = releasePendingInputEdit;
  proto.getPendingInputEditLock = getPendingInputEditLock;
  proto.reorderPendingInput = reorderPendingInput;
  proto.setQueueAutoDrain = setQueueAutoDrain;
  proto.completeExternalQueueDrain = completeExternalQueueDrain;
  proto.setFollowupMode = setFollowupMode;
  proto.emitModelSelected = emitModelSelected;
  proto.emitModeChanged = emitModeChanged;
  proto.discardPersistedPendingSteerInputs = discardPersistedPendingSteerInputs;
  proto.discardHeldPendingInputById = discardHeldPendingInputById;
  proto.clearAllPendingInputs = clearAllPendingInputs;
  proto.createDefaultSubagentPort = createDefaultSubagentPort;
  proto.ensureContextInitialized = ensureContextInitialized;
  proto.getSkillCatalog = getSkillCatalog;
  proto.createContextBuilderFromSnapshot = createContextBuilderFromSnapshot;
  proto.loadProjectMemoryRoot = loadProjectMemoryRoot;
  proto.logMemorySkipped = logMemorySkipped;
  proto.injectPluginReferenceReminderFromTurn = injectPluginReferenceReminderFromTurn;
  proto.initializeMcp = initializeMcp;
  proto.refreshMcpToolsIfChanged = refreshMcpToolsIfChanged;
  proto.startMcpStartup = startMcpStartup;
  proto.discoverSkillsForContext = discoverSkillsForContext;
  proto.createConfigOnlyContextSnapshot = createConfigOnlyContextSnapshot;
  proto.initializeMessageHistoryFromContext = initializeMessageHistoryFromContext;
  proto.extractToolCallsFromResult = extractToolCallsFromResult;
  proto.shouldStreamModelText = shouldStreamModelText;
  proto.runModelTextRequest = runModelTextRequest;
  proto.emitModelStreamingEvent = emitModelStreamingEvent;
  proto.createModelStatusSink = createModelStatusSink;
  proto.logModelNetworkStatus = logModelNetworkStatus;
  proto.logContextUsageSnapshot = logContextUsageSnapshot;
  proto.logModelRequestSteeringContext = logModelRequestSteeringContext;
  proto.buildModelMessageTailDiagnostics = buildModelMessageTailDiagnostics;
  proto.buildContextUsageSnapshot = buildContextUsageSnapshot;
  proto.buildContextUsageBreakdownFromSnapshot = buildContextUsageBreakdownFromSnapshot;
  proto.buildContextUsageCategory = buildContextUsageCategory;
  proto.buildToolUsageDetail = buildToolUsageDetail;
  proto.buildSkillUsageDetails = buildSkillUsageDetails;
  proto.buildMessageRoleBreakdown = buildMessageRoleBreakdown;
  proto.estimatedMetric = estimatedMetric;
  proto.estimatedMetricFromKnown = estimatedMetricFromKnown;
  proto.sumMetrics = sumMetrics;
  installRuntimeExecutionMethods(proto);
}
