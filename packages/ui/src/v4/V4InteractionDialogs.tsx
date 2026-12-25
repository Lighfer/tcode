import { useCallback, useMemo, useRef, useState } from "react";
import type { TCodeElicitationRequest, TCodePermissionOption, TCodeProvider } from "@tcode/shared";
import { captureRecentOrder } from "@/lib/composerRecent.js";
import { resolveComposerScope, type ComposerScope } from "@/v4/composer/composerDraftStore.js";
import {
  committedPermissionGrantMode,
  permissionGrantMode,
  type ConversationSnapshot,
} from "@tcode/shared/tcode-protocol-v4";
import { ElicitationDialog } from "@/ElicitationDialog.js";
import { PermissionDialog } from "@/PermissionDialog.js";
import { workflowSessionModelOf } from "@/components/workflow-timeline/workflowRunSettings.js";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { usePendingInteractionTaskNotifications } from "@/hooks/useTaskNotifications.js";
import { logger } from "@/logger.js";
import { useTCodeStoreWithDefault } from "@/store/StoreProvider.js";
import {
  getTaskUiState,
  getWorkspaceState,
  useTCodeSessionStore,
} from "@/store/tcodeSessionStore.js";
import { createCommandEnvelope } from "@/v4/commandFactory.js";
import { pendingCommandRegistry } from "@/v4/pendingCommandRegistry.js";
import {
  pendingPermissionToLegacyRequest,
  pendingUserInputToElicitationRequest,
  pendingUserInputToViewModel,
} from "@/v4/pendingInteractionAdapter.js";
import { V4UserInputDialog } from "@/v4/V4UserInputDialog.js";
import { reportAppTelemetryEvent } from "@/lib/appTelemetry.js";
import {
  buildPermissionPromptResultTelemetryEvent,
  createPermissionPromptShownClock,
  resolveConversationRewindTarget,
} from "@tcode/shared/conversation-telemetry";

// 授权弹窗首次在本窗口出现的时间（wait_ms 起点）。按 interactionId 存在模块级：切换会话、
// SessionPane 重挂载都不能重置计时；不用 CLI 的 createdAt，远程工作区两端时钟可能不一致。
const permissionPromptShownClock = createPermissionPromptShownClock();
import { PluginInstallCard } from "@/v4/PluginInstallCard.js";
import { useV4Conversation } from "@/v4/V4ConversationContext.js";
import { useV4ElicitationHelpers, useWorkspaceHookReviewSync } from "@/v4/useV4InteractionHooks.js";
export {
  createInteractionAutoResolutionIntentTracker,
  type InteractionAutoResolutionIntentTracker,
} from "@/v4/interactionAutoResolutionCommand.js";

export interface V4InteractionDialogsProps {
  sessionId: string;
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  isWebRemoteControl?: boolean;
  provider?: TCodeProvider;
  snapshot: ConversationSnapshot | null;
  onCommandSettled?: (commandId: string) => void;
  resolveRecentScope?: (sessionId: string) => Promise<ComposerScope>;
  onPlanInteractionAccepted?: (interactionId: string) => void;
}

export function getCurrentSessionInteractionSnapshot(
  sessionId: string,
  snapshot: ConversationSnapshot | null,
): ConversationSnapshot | null {
  return snapshot?.sessionId === sessionId ? snapshot : null;
}

function buildV4ElicitationProgressKey(request: TCodeElicitationRequest): string {
  return `${request.requestId}:${request.currentQuestionIndex ?? 0}:${JSON.stringify(request.answerDrafts ?? {})}`;
}

/**
 * 竖切：把 projection.pendingInteractions 接到 PermissionDialog / userInput 弹窗。
 * ChatView 删除后若无此组件，带 tool 权限的会话会永久阻塞。
 */
export function V4InteractionDialogs({
  sessionId,
  workspacePath,
  workspaceIdentity,
  remoteSessionId,
  isWebRemoteControl = false,
  provider,
  snapshot,
  onCommandSettled,
  resolveRecentScope,
  onPlanInteractionAccepted,
}: V4InteractionDialogsProps) {
  const { sendCommand } = useV4Conversation();
  const platform = useOptionalPlatform();
  const { intl } = useTCodeIntl();
  // task 切换时 sessionId 会先更新，旧 task snapshot 可能再保留一帧。
  // 若直接使用旧 snapshot，会把当前 task 的 renderer-local 问答草稿误判为过期并清理。
  const currentSnapshot = getCurrentSessionInteractionSnapshot(sessionId, snapshot);
  // 工作流确认窗里「会话模型」那一项的名字（与 run 卡「配置」弹层同一个来源）。
  const workflowSessionModel = useMemo(
    () => workflowSessionModelOf(currentSnapshot?.config),
    [currentSnapshot?.config],
  );
  // Bug 根因：workspaceHookReview 是 Settings/Hooks 处理的特殊交互，不能由通用 Dialog 渲染；
  // 但它可以和 permission/userInput 共存，固定读取 [0] 会遮挡后续真正需要弹窗的交互。
  // 这里只选择本组件可渲染的首个交互，同时保留 permission/userInput 的队列顺序。
  const pending =
    currentSnapshot?.pendingInteractions.find(
      (interaction) =>
        interaction.payload.kind === "permission" ||
        interaction.payload.kind === "userInput" ||
        interaction.payload.kind === "pluginInstall",
    ) ?? null;
  const workspaceHookReview = currentSnapshot?.pendingInteractions.find(
    (interaction) => interaction.payload.kind === "workspaceHookReview",
  );
  const notificationEnabled = useTCodeStoreWithDefault((state) => state.notificationEnabled, true);
  const localElicitationDraft = useTCodeSessionStore((state) => {
    if (!pending || pending.payload.kind !== "userInput") return undefined;
    return getTaskUiState(getWorkspaceState(state, workspacePath, workspaceIdentity), sessionId)
      .elicitationFormDraftsByRequestId[pending.interactionId];
  });
  usePendingInteractionTaskNotifications({
    snapshot: currentSnapshot,
    enabled: notificationEnabled,
    platform,
    formatMessage: intl.formatMessage,
  });
  useWorkspaceHookReviewSync({
    sessionId,
    workspacePath,
    workspaceIdentity,
    remoteSessionId,
    sendCommand,
    onCommandSettled,
    workspaceHookReview,
  });
  const {
    autoResolutionIntentRef,
    loggedSnoozeSourceIdsRef,
    persistElicitationDraft,
    removeElicitationDraft,
    sendSnoozeOnce,
  } = useV4ElicitationHelpers({
    sessionId,
    workspacePath,
    workspaceIdentity,
    currentSnapshot,
    pending,
    sendCommand,
    onCommandSettled,
  });
  const [permissionResponse, setPermissionResponse] = useState<{
    interactionId: string;
    pending: boolean;
    failed: boolean;
    committedMode?: "guarded" | "yolo";
  } | null>(null);
  const permissionResponseFlight = useRef<string | null>(null);

  const resolveInteraction = useCallback(
    async (
      interactionId: string,
      answer: {
        optionId?: string;
        freeText?: string;
        action?: "accept" | "decline" | "cancel";
        content?: Record<string, unknown>;
      },
    ) => {
      const envelope = createCommandEnvelope({
        type: "resolveInteraction",
        sessionId,
        payload: { interactionId, answer },
      });
      // 权限/freeText/content 不落盘；registry 只持摘要，用于 ACK 丢失后的 query 对账。
      try {
        const mode = permissionGrantMode(answer.optionId);
        if (mode) {
          const order = captureRecentOrder();
          pendingCommandRegistry.record(
            envelope,
            { workspace: { workspacePath, workspaceIdentity } },
            async () => ({
              order,
              mode,
              scope: resolveRecentScope
                ? await resolveRecentScope(sessionId)
                : resolveComposerScope(null, workspaceIdentity),
            }),
          );
        } else pendingCommandRegistry.record(envelope);
        const ack = await sendCommand(envelope);
        pendingCommandRegistry.applyAck(envelope, ack);
        const accepted =
          ack.status === "accepted" || ack.status === "duplicate" || ack.status === "noop";
        if (!accepted) {
          logger.warn("[v4-interaction] resolveInteraction 被拒绝", {
            interactionId,
            status: ack.status,
            reasonCode: ack.reasonCode,
          });
        }
        return {
          accepted,
          ackStatus: ack.status,
          committedMode:
            mode && ack.status === "failed"
              ? committedPermissionGrantMode(ack.reasonCode)
              : undefined,
        };
      } catch (error) {
        logger.error("[v4-interaction] resolveInteraction 失败", { interactionId, error });
        return { accepted: false, ackStatus: "failed", committedMode: undefined };
      } finally {
        onCommandSettled?.(envelope.commandId);
      }
    },
    [
      onCommandSettled,
      sendCommand,
      sessionId,
      resolveRecentScope,
      workspaceIdentity,
      workspacePath,
    ],
  );

  if (!pending) {
    return null;
  }

  // workspaceHookReview 只能由 Settings/Hooks 行内 Trust 处理；绝不降级成通用 Dialog。
  if (pending.payload.kind === "workspaceHookReview") {
    return null;
  }
  if (pending.payload.kind === "pluginInstall") {
    return (
      <PluginInstallCard
        key={pending.interactionId}
        request={pending.payload}
        onRespond={(optionId) =>
          resolveInteraction(pending.interactionId, { optionId }).then(({ accepted }) => accepted)
        }
      />
    );
  }

  if (pending.payload.kind === "permission") {
    permissionPromptShownClock.markShown(pending.interactionId, Date.now());
    const permissionPayload = pending.payload;
    const response =
      permissionResponse?.interactionId === pending.interactionId ? permissionResponse : null;
    const request = pendingPermissionToLegacyRequest(sessionId, {
      ...pending,
      payload: pending.payload,
    });
    return (
      // 连续 permission 会复用输入框焦点状态，按 interaction 重建。
      <PermissionDialog
        key={pending.interactionId}
        request={request}
        permissionMode={currentSnapshot?.config?.mode}
        modeSwitch={pending.payload.modeSwitch}
        workspacePath={workspacePath}
        {...(workspaceIdentity === undefined ? {} : { workspaceIdentity })}
        {...(remoteSessionId === undefined ? {} : { remoteSessionId })}
        {...(workflowSessionModel === undefined ? {} : { workflowSessionModel })}
        isWebRemoteControl={isWebRemoteControl}
        provider={provider}
        responding={response?.pending}
        committedMode={response?.committedMode}
        responseError={
          response?.failed
            ? response.committedMode
              ? intl.formatMessage(
                  { id: "chat.permission.retryCommittedMode" },
                  { mode: intl.formatMessage({ id: `mode.label.glm.${response.committedMode}` }) },
                )
              : intl.formatMessage({ id: "chat.permission.responseFailed" })
            : undefined
        }
        onRespond={(_requestId, option: TCodePermissionOption, feedback, content) => {
          if (permissionResponseFlight.current === pending.interactionId) return;
          const interactionId = pending.interactionId;
          permissionResponseFlight.current = interactionId;
          setPermissionResponse({
            interactionId,
            pending: true,
            failed: false,
            committedMode: response?.committedMode,
          });
          // content：工作流确认窗里改过的设置，只在放行应答上（docs/dynamic-workflow/launch.md
          // 「Adjusting the settings in the window」）。
          void resolveInteraction(interactionId, {
            optionId: option.optionId,
            ...(feedback ? { freeText: feedback } : {}),
            ...(content === undefined ? {} : { content }),
          }).then(({ accepted, ackStatus, committedMode }) => {
            // 已收口过的 interaction 不再上报（双击 / 连点）；规则见 createPermissionPromptShownClock。
            const claim = permissionPromptShownClock.claimReport(interactionId, ackStatus);
            if (platform && claim.report) {
              void reportAppTelemetryEvent(
                platform,
                buildPermissionPromptResultTelemetryEvent({
                  sessionId,
                  // anchorRowId 所在轮次的 sourceCommandId，与该轮 agent_step 的 message_id 一致。
                  messageId:
                    pending.anchorRowId === null || !currentSnapshot
                      ? undefined
                      : resolveConversationRewindTarget(
                          currentSnapshot.rows.window,
                          pending.anchorRowId,
                        ).targetMessageId,
                  toolName: permissionPayload.toolName,
                  toolCallId: permissionPayload.toolCallId,
                  option,
                  feedback,
                  fromSubagent: permissionPayload.origin?.kind === "subagent",
                  askMode: currentSnapshot?.config?.mode,
                  modeSwitch: permissionPayload.modeSwitch,
                  shownAt: claim.shownAt,
                  respondedAt: Date.now(),
                  ackStatus,
                }),
                "V4InteractionDialogs",
              );
            }
            if (permissionResponseFlight.current !== interactionId) return;
            permissionResponseFlight.current = null;
            setPermissionResponse({
              interactionId,
              pending: false,
              failed: !accepted,
              committedMode: committedMode ?? response?.committedMode,
            });
          });
        }}
      />
    );
  }

  const elicitationRequest = pendingUserInputToElicitationRequest(sessionId, {
    ...pending,
    payload: pending.payload,
  });
  if (elicitationRequest) {
    const isExitPlanMode = pending.payload.toolName?.trim().toLowerCase() === "exitplanmode";
    const isAskUserQuestion =
      pending.payload.toolName?.trim().toLowerCase() === "askuserquestion" ||
      pending.autoResolution !== undefined;
    return (
      <ElicitationDialog
        key={buildV4ElicitationProgressKey(elicitationRequest)}
        request={elicitationRequest}
        initialFormDraft={localElicitationDraft}
        onFormDraftChange={persistElicitationDraft}
        autoResolution={isAskUserQuestion ? pending.autoResolution : undefined}
        onFirstInteraction={
          isAskUserQuestion
            ? (source) => {
                if (!loggedSnoozeSourceIdsRef.current.has(pending.interactionId)) {
                  loggedSnoozeSourceIdsRef.current.add(pending.interactionId);
                  logger.debug("[v4-interaction] AskUserQuestion 请求暂停自动结束", {
                    interactionId: pending.interactionId,
                    source,
                  });
                }
                autoResolutionIntentRef.current.markInteracted(pending.interactionId);
                return sendSnoozeOnce(pending.interactionId, Boolean(pending.autoResolution));
              }
            : undefined
        }
        onRespond={(_requestId, action, content) => {
          void resolveInteraction(pending.interactionId, {
            action,
            ...(content ? { content } : {}),
          }).then(({ accepted }) => {
            if (!accepted) return;
            removeElicitationDraft(pending.interactionId);
            if (isExitPlanMode) {
              // Plan 回执 ACK 与 replayable pending 清场是两条异步路径。
              // 这里只上报已接受的 Plan interaction，由手机 pane 在仍读到旧权威状态时触发恢复。
              onPlanInteractionAccepted?.(pending.interactionId);
            }
          });
        }}
      />
    );
  }

  const model = pendingUserInputToViewModel({
    ...pending,
    payload: pending.payload,
  });
  return (
    <V4UserInputDialog
      model={model}
      onSubmit={(answer) => {
        void resolveInteraction(pending.interactionId, answer);
      }}
    />
  );
}
