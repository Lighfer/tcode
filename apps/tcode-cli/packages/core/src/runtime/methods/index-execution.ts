import { toScheduleState } from "./resume.js";
import { resumeFromStore } from "./resume.js";
import { readSessionTodosForContext } from "./resume.js";
import { readSessionTargetForContext } from "./resume.js";
import { injectTargetStateIntoMessageHistory } from "./resume.js";
import { recordTargetChanged } from "./target.js";
import { recordGoalStateChangeReminder } from "./goal-state-reminder.js";
import { continueActiveTargetIfIdle } from "./target.js";
import { continueActiveTargetLoop } from "./target-continuation-loop.js";
import { targetContinuationCandidate } from "./target.js";
import { accountTargetTurnCompletion } from "./target.js";
import { startTargetTurnAccounting } from "./target.js";
import { heartbeatTargetTurnAccounting } from "./target.js";
import { finishTargetTurnAccounting } from "./target.js";
import { pauseActiveTargetForCancellation } from "./target.js";
import { activatePausedTargetAfterResume } from "./target.js";
import {
  runSessionStartHooks,
  runStopHooks,
  runUserPromptSubmitHooks,
  shouldContinueAfterStopHooks,
} from "./hooks.js";
import { executeTurn, executeTurnCommand } from "./turn.js";
import { admitPrompt } from "./prompt-admission.js";
import { executeManualCompact } from "./compact.js";
import { autoCompactIfNeeded } from "./compact.js";
import { microcompactIfNeeded } from "./microcompact.js";
import { reactiveCompactAfterContextExceeded } from "./compact.js";
import { compactActiveConversation } from "./compact-active.js";
import { executeRewindCommand } from "./rewind.js";
import { formatRewindStatus } from "./rewind.js";
import { rewindWorkspaceToCheckpoint } from "./rewind.js";
import { finishUnavailableRewind } from "./rewind.js";
import { rewindConversationToMessage } from "./rewind-message.js";
import { rewindCascadeToMessage } from "./rewind-message.js";
import { rewindToMessage } from "./rewind-message.js";
import { rewindWorkspaceToMessage } from "./rewind-message.js";
import { restoreWorkspaceCheckpointArtifact } from "./workspace-checkpoints.js";
import { copySessionMessagesForFork } from "./workspace-checkpoints.js";
import { listWorkspaceCheckpoints } from "./workspace-checkpoints.js";
import { forkWorkspaceFromCheckpoint } from "./workspace-checkpoints.js";
import {
  createSelectionSideConversation,
  forkConversationBeforeMessage,
  forkStableConversationAtMessage,
} from "./session-fork.js";
import { loadCheckpointMessagePreviews } from "./workspace-checkpoints.js";
import { applyWorkspaceFileRewind, previewWorkspaceFileRewind } from "./file-rewind.js";
import { scheduleTools } from "./tools.js";
import { executeTools } from "./tools.js";
import { emitToolScheduledEvents } from "./tools.js";
import { emitFileMutationCheckpoint } from "./tools.js";
import { emitPermissionRequest } from "./tools.js";
import { resolvePermission } from "./tools.js";
import {
  cancelBackgroundTask,
  cancelRunningRuntimeBackgroundTasks,
  hasRunningBackgroundTasks,
  hasRuntimeTask,
  stopBackgroundTask,
} from "./background.js";
import { buildBackgroundTaskPayload } from "./background.js";
import { readBackgroundBashOutput } from "./background-bash-output.js";
import { createEvent } from "./events.js";
import { appendEvent } from "./events.js";
import { notifyEventSinks } from "./events.js";
import { ensureSessionPersisted, isSessionPersisted } from "./events.js";
import { buildCompactTimelinePayload } from "./compact-persistence.js";
import { persistCompactTimeline } from "./compact-persistence.js";
import { finishCompactTimelineFailure } from "./compact-persistence.js";
import { recoverInterruptedCompactTimelines } from "./compact-persistence.js";
import { persistCompactSummary } from "./compact-persistence.js";
import {
  persistAssistantMessage,
  persistMessage,
  persistPart,
  persistSyntheticUserNotice,
  persistSyntheticUserNoticeForSession,
  persistUserPrompt,
  rebuildProjection,
} from "./message-persistence.js";
import {
  persistAssistantTimelinePartForSession,
  persistPendingModelChangeTimeline,
  persistPendingWorktreeCreationTimeline,
  recordPendingModelChange,
  recordPendingWorktreeCreation,
} from "./timeline-persistence.js";
import { generateWorkspaceText } from "./workspace-generate-text.js";
import { sampleModel } from "./sample-model.js";
import {
  drainMemoryExtractions,
  isProjectMemoryEnabled,
} from "../helpers/project-memory-extraction.js";

/** 安装 Turn 执行、持久化、工具与后台控制相关的 runtime 原型方法。 */
export function installRuntimeExecutionMethods(proto: Record<string, unknown>): void {
  proto.toScheduleState = toScheduleState;
  proto.resumeFromStore = resumeFromStore;
  proto.readSessionTodosForContext = readSessionTodosForContext;
  proto.readSessionTargetForContext = readSessionTargetForContext;
  proto.injectTargetStateIntoMessageHistory = injectTargetStateIntoMessageHistory;
  proto.recordTargetChanged = recordTargetChanged;
  proto.recordGoalStateChangeReminder = recordGoalStateChangeReminder;
  proto.continueActiveTargetIfIdle = continueActiveTargetIfIdle;
  proto.continueActiveTargetLoop = continueActiveTargetLoop;
  proto.targetContinuationCandidate = targetContinuationCandidate;
  proto.accountTargetTurnCompletion = accountTargetTurnCompletion;
  proto.startTargetTurnAccounting = startTargetTurnAccounting;
  proto.heartbeatTargetTurnAccounting = heartbeatTargetTurnAccounting;
  proto.finishTargetTurnAccounting = finishTargetTurnAccounting;
  proto.pauseActiveTargetForCancellation = pauseActiveTargetForCancellation;
  proto.activatePausedTargetAfterResume = activatePausedTargetAfterResume;
  proto.runSessionStartHooks = runSessionStartHooks;
  proto.runUserPromptSubmitHooks = runUserPromptSubmitHooks;
  proto.runStopHooks = runStopHooks;
  proto.shouldContinueAfterStopHooks = shouldContinueAfterStopHooks;
  proto.executeTurn = executeTurn;
  proto.admitPrompt = admitPrompt;
  proto.executeTurnCommand = executeTurnCommand;
  proto.executeManualCompact = executeManualCompact;
  proto.autoCompactIfNeeded = autoCompactIfNeeded;
  proto.microcompactIfNeeded = microcompactIfNeeded;
  proto.reactiveCompactAfterContextExceeded = reactiveCompactAfterContextExceeded;
  proto.compactActiveConversation = compactActiveConversation;
  proto.executeRewindCommand = executeRewindCommand;
  proto.formatRewindStatus = formatRewindStatus;
  proto.rewindWorkspaceToCheckpoint = rewindWorkspaceToCheckpoint;
  proto.rewindToMessage = rewindToMessage;
  proto.rewindCascadeToMessage = rewindCascadeToMessage;
  proto.rewindConversationToMessage = rewindConversationToMessage;
  proto.rewindWorkspaceToMessage = rewindWorkspaceToMessage;
  proto.finishUnavailableRewind = finishUnavailableRewind;
  proto.restoreWorkspaceCheckpointArtifact = restoreWorkspaceCheckpointArtifact;
  proto.copySessionMessagesForFork = copySessionMessagesForFork;
  proto.listWorkspaceCheckpoints = listWorkspaceCheckpoints;
  proto.forkWorkspaceFromCheckpoint = forkWorkspaceFromCheckpoint;
  proto.forkStableConversationAtMessage = forkStableConversationAtMessage;
  proto.createSelectionSideConversation = createSelectionSideConversation;
  proto.forkConversationBeforeMessage = forkConversationBeforeMessage;
  proto.loadCheckpointMessagePreviews = loadCheckpointMessagePreviews;
  proto.previewWorkspaceFileRewind = previewWorkspaceFileRewind;
  proto.applyWorkspaceFileRewind = applyWorkspaceFileRewind;
  proto.scheduleTools = scheduleTools;
  proto.executeTools = executeTools;
  proto.emitToolScheduledEvents = emitToolScheduledEvents;
  proto.emitFileMutationCheckpoint = emitFileMutationCheckpoint;
  proto.emitPermissionRequest = emitPermissionRequest;
  proto.resolvePermission = resolvePermission;
  proto.readBackgroundBashOutput = readBackgroundBashOutput;
  proto.cancelBackgroundTask = cancelBackgroundTask;
  proto.stopBackgroundTask = stopBackgroundTask;
  proto.cancelRunningRuntimeBackgroundTasks = cancelRunningRuntimeBackgroundTasks;
  proto.hasRunningBackgroundTasks = hasRunningBackgroundTasks;
  proto.hasRuntimeTask = hasRuntimeTask;
  proto.buildBackgroundTaskPayload = buildBackgroundTaskPayload;
  proto.createEvent = createEvent;
  proto.appendEvent = appendEvent;
  proto.notifyEventSinks = notifyEventSinks;
  proto.ensureSessionPersisted = ensureSessionPersisted;
  proto.isSessionPersisted = isSessionPersisted;
  proto.buildCompactTimelinePayload = buildCompactTimelinePayload;
  proto.persistCompactTimeline = persistCompactTimeline;
  proto.finishCompactTimelineFailure = finishCompactTimelineFailure;
  proto.recoverInterruptedCompactTimelines = recoverInterruptedCompactTimelines;
  proto.persistCompactSummary = persistCompactSummary;
  proto.persistUserPrompt = persistUserPrompt;
  proto.recordPendingModelChange = recordPendingModelChange;
  proto.recordPendingWorktreeCreation = recordPendingWorktreeCreation;
  proto.persistPendingWorktreeCreationTimeline = persistPendingWorktreeCreationTimeline;
  proto.persistPendingModelChangeTimeline = persistPendingModelChangeTimeline;
  proto.persistSyntheticUserNotice = persistSyntheticUserNotice;
  proto.persistSyntheticUserNoticeForSession = persistSyntheticUserNoticeForSession;
  proto.persistAssistantTimelinePartForSession = persistAssistantTimelinePartForSession;
  proto.persistAssistantMessage = persistAssistantMessage;
  proto.persistMessage = persistMessage;
  proto.persistPart = persistPart;
  proto.rebuildProjection = rebuildProjection;
  proto.generateWorkspaceText = generateWorkspaceText;
  proto.sampleModel = sampleModel;
  proto.drainMemoryExtractions = drainMemoryExtractions;
  proto.isProjectMemoryEnabled = isProjectMemoryEnabled;
}
