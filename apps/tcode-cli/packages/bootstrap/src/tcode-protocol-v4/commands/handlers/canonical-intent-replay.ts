// edit/retry 的 canonical intent 重发原语：截断后将解析出的原始意图（或本次编辑覆盖配置）重新发起为新轮。
import type {
  CommandEnvelope,
  CommandPayloadMap,
  CommandResult,
} from "@tcode/shared/tcode-protocol-v4";
import { countImageAttachments } from "@tcode/shared/model-image-limit";
import { normalizeGenUiInput } from "@tcode/core";
import { mapAttachmentRefsToTurnAttachments } from "../attachment-refs.js";
import {
  hasPromptInput,
  resolveSubmittedExecutionState,
  V4InputAdmissionRejectedError,
} from "../input-admission.js";
import { inputIntentMetadataFromCanonical, resolveEditedInput } from "../input-intent.js";
import {
  preflightPromptTurn,
  startPreflightedPromptTurn,
  V4PromptRejectedError,
} from "../prompt-turn.js";
import { createModelExecutionContext } from "../../../tcode-protocol/model-execution.js";
import type { V4CommandCoreHost, V4SessionRecordView } from "../types.js";
import {
  applyGoalCommand,
  applyResumeGoal,
  preflightCompactOperation,
  preflightGoalModel,
  startManualCompact,
} from "./goal-compact.js";
import { selectionSideSessionHandlers } from "./selection-side-session.js";
import type { ConversationEditTarget } from "../../product-projection.js";

const EDIT_QUEUE_FALLBACK_REASON = "edit.admissionRace";

export function stableAttachmentRefs(editTarget: ConversationEditTarget) {
  return editTarget.intent.attachments?.flatMap((attachment) =>
    attachment.ref ? [{ ...attachment, ref: attachment.ref }] : [],
  );
}

export function buildCanonicalIntent(
  record: V4SessionRecordView,
  envelope: CommandEnvelope,
  editTarget: ConversationEditTarget,
  text: string,
  attachmentRefs: ReturnType<typeof stableAttachmentRefs>,
  requireQueue: boolean,
) {
  // composer 编辑态复用普通发送工具栏：edit 携带的模型/模式/Plan 是本次重跑的提交配置；
  // 缺省（旧客户端、retry）沿用原 canonical intent。
  const editPayload =
    envelope.type === "editUserQuery"
      ? (envelope.payload as CommandPayloadMap["editUserQuery"])
      : undefined;
  const normalizedInput = normalizeGenUiInput(
    text,
    editPayload?.genUiContext ?? editTarget.intent.genUiContext,
  );
  const intent = inputIntentMetadataFromCanonical(
    envelope,
    {
      ...editTarget.intent,
      conversationQuotes: editPayload?.conversationQuotes ?? editTarget.intent.conversationQuotes,
      genUiContext: normalizedInput.genUiContext,
      sharedContextRefs: editPayload?.replacementKind
        ? editPayload.context_refs
        : (editPayload?.context_refs ?? editTarget.intent.sharedContextRefs),
      source: editPayload?.replacementKind ? editPayload.source : editTarget.intent.source,
      requestedDelivery: editPayload?.replacementKind
        ? "startNow"
        : editTarget.intent.requestedDelivery,
      admittedDelivery: editPayload?.replacementKind
        ? "startNow"
        : editTarget.intent.admittedDelivery,
      fallbackReasonCode: editPayload?.replacementKind
        ? undefined
        : editTarget.intent.fallbackReasonCode,
      modelSelection: editPayload?.modelSelection ?? editTarget.intent.modelSelection,
      mode: editPayload?.mode ?? editTarget.intent.mode,
      planEnabled: editPayload?.planEnabled ?? editTarget.intent.planEnabled,
      attachmentRefs,
      provenance: editTarget.intent.provenance,
    },
    normalizedInput.text,
  );
  if (requireQueue) {
    intent.modelSelection ??= resolveSubmittedExecutionState(record, {}).modelSelection;
    intent.requestedDelivery = "queue";
    intent.admittedDelivery = "queue";
    intent.fallbackReasonCode = EDIT_QUEUE_FALLBACK_REASON;
  }
  return intent;
}

/** destructive edit/retry 在提交 branch cut 前调用；只检查模型，不接纳输入。 */
export async function preflightCanonicalIntent(
  host: V4CommandCoreHost,
  record: V4SessionRecordView,
  envelope: CommandEnvelope,
  editTarget: ConversationEditTarget,
  text: string,
  attachmentRefs: ReturnType<typeof stableAttachmentRefs>,
  attachments: Awaited<ReturnType<typeof mapAttachmentRefsToTurnAttachments>>,
  preparedIntent?: ReturnType<typeof buildCanonicalIntent>,
): Promise<ReturnType<typeof buildCanonicalIntent>> {
  const editPayload =
    envelope.type === "editUserQuery"
      ? (envelope.payload as CommandPayloadMap["editUserQuery"])
      : undefined;
  const intent =
    preparedIntent ??
    buildCanonicalIntent(record, envelope, editTarget, text, attachmentRefs, false);
  if (editTarget.intent.kind === "sendGoalCommand") {
    preflightGoalModel(
      record,
      intent.modelSelection ?? record.app.runtime?.getSessionModelSelection?.(),
      intent.planEnabled,
    );
    return intent;
  }
  await preflightPromptTurn(host, record, {
    content: intent.text ?? text,
    inputId: envelope.commandId,
    intent,
    ...(editPayload?.modelExecution
      ? { modelExecution: createModelExecutionContext(editPayload.modelExecution) }
      : {}),
    ...(attachments ? { attachments } : {}),
  });
  return intent;
}

export async function startCanonicalIntent(
  host: V4CommandCoreHost,
  record: V4SessionRecordView,
  envelope: CommandEnvelope,
  editTarget: ConversationEditTarget,
  text: string,
  attachmentRefs: ReturnType<typeof stableAttachmentRefs>,
  attachments: Awaited<ReturnType<typeof mapAttachmentRefsToTurnAttachments>>,
  options?: {
    requireQueue?: boolean;
    requireIdle?: boolean;
    displayText?: string;
    foregroundPromotionLeaseId?: string;
    preparedIntent?: ReturnType<typeof buildCanonicalIntent>;
  },
): Promise<void> {
  const requireQueue = options?.requireQueue === true;
  const editPayload =
    envelope.type === "editUserQuery"
      ? (envelope.payload as CommandPayloadMap["editUserQuery"])
      : undefined;
  const intent =
    (!requireQueue ? options?.preparedIntent : undefined) ??
    buildCanonicalIntent(record, envelope, editTarget, text, attachmentRefs, requireQueue);
  if (editTarget.intent.kind === "sendGoalCommand") {
    await applyGoalCommand(host, record, {
      inputId: envelope.commandId,
      objective: text,
      displayText: options?.displayText,
      heldQueueDisposition: "keepQueueAndSend",
      preflighted: true,
      foregroundPromotionLeaseId: options?.foregroundPromotionLeaseId,
      intent,
    });
    return;
  }
  const started = await startPreflightedPromptTurn(host, record, {
    content: intent.text ?? text,
    inputId: envelope.commandId,
    intent,
    ...(requireQueue
      ? { requireQueue: true }
      : editPayload?.modelExecution
        ? { modelExecution: createModelExecutionContext(editPayload.modelExecution) }
        : {}),
    ...(attachments ? { attachments } : {}),
    ...(intent.sharedContextRefs ? { sharedContextRefs: intent.sharedContextRefs } : {}),
    ...(options?.requireIdle && !requireQueue ? { requireIdle: true } : {}),
  });
  if (requireQueue && started.admission.kind !== "queued") {
    throw new Error("edited input was not admitted to the queue");
  }
}

/** Prepare/freeze the new input before any destructive change. Execution delegates to the
 * same primitive used by the corresponding ordinary submission, after the caller rewinds. */
export async function prepareEditReplacement(
  host: V4CommandCoreHost,
  record: V4SessionRecordView,
  envelope: CommandEnvelope,
  originalTarget: ConversationEditTarget,
) {
  const payload = envelope.payload as CommandPayloadMap["editUserQuery"];
  const replacement = resolveEditedInput(payload, originalTarget);
  const editTarget: ConversationEditTarget = {
    ...originalTarget,
    intent: {
      ...originalTarget.intent,
      kind: replacement.kind === "sendGoalCommand" ? "sendGoalCommand" : "sendText",
    },
  };
  const attachmentRefs = replacement.attachments;
  if (!hasPromptInput(payload.newText, attachmentRefs) && !replacement.conversationQuotes?.length) {
    throw new V4InputAdmissionRejectedError("proto.invalidPayload", "input must not be empty");
  }
  const attachments = await mapAttachmentRefsToTurnAttachments(record.app, attachmentRefs);
  if (countImageAttachments(attachments)) {
    record.app.runtime.validatePromptImageAttachments(
      attachments,
      payload.modelSelection ?? editTarget.intent.modelSelection,
      payload.modelExecution
        ? createModelExecutionContext(payload.modelExecution).requestDependencies
        : undefined,
    );
  }
  const preparedIntent = buildCanonicalIntent(
    record,
    envelope,
    editTarget,
    replacement.canonicalText,
    attachmentRefs,
    false,
  );
  switch (replacement.kind) {
    case "compact":
      preflightCompactOperation(host, record);
      preflightGoalModel(
        record,
        preparedIntent.modelSelection ?? record.app.runtime?.getSessionModelSelection?.(),
      );
      break;
    case "resumeGoal":
      preflightGoalModel(
        record,
        record.app.runtime?.getSessionModelSelection?.(),
        record.app.runtime?.getPlanEnabled?.() ?? record.app.getMode?.() === "plan",
      );
      break;
    case "createSelectionSideSession":
      if (!host.createSelectionSideSession)
        throw new V4InputAdmissionRejectedError(
          "proto.invalidPayload",
          "Selection side chat is unavailable",
        );
      preflightGoalModel(
        record,
        payload.modelSelection ?? record.app.runtime?.getSessionModelSelection?.(),
      );
      break;
    default:
      await preflightCanonicalIntent(
        host,
        record,
        envelope,
        editTarget,
        replacement.canonicalText,
        attachmentRefs,
        attachments,
        preparedIntent,
      );
  }
  async function execute(
    foregroundPromotionLeaseId?: string,
  ): Promise<{ result?: CommandResult; leaseTransferred: boolean }> {
    switch (replacement.kind) {
      case "compact":
        await startManualCompact(host, record, {
          inputId: envelope.commandId,
          intent: {
            ...preparedIntent,
            kind: "compact",
            text: "/compact",
            mode: undefined,
            planEnabled: undefined,
            requestedDelivery: "startNow",
            admittedDelivery: "startNow",
          },
          preflighted: true,
          foregroundPromotionLeaseId,
        });
        return { leaseTransferred: true };
      case "resumeGoal": {
        await applyResumeGoal(host, record, {
          inputId: envelope.commandId,
          preflighted: true,
          foregroundPromotionLeaseId,
        });
        const result = {
          type: "editUserQuery",
          disposition: "rewind",
          sessionId: record.app.sessionId,
          replacementKind: "resumeGoal",
        } as const;
        try {
          await host.recordPersistentCommandFact?.(record.app.sessionId, "timeline", {
            commandId: envelope.commandId,
            status: "accepted",
            revisionAtDecision: envelope.baseRevision ?? 0,
            result,
          });
        } catch (error) {
          host.logger?.warn?.("v4 edit resumeGoal persistent command fact failed", {
            commandId: envelope.commandId,
            error: String(error),
          });
        }
        return { result, leaseTransferred: true };
      }
      case "createSelectionSideSession": {
        const result = await selectionSideSessionHandlers.createSelectionSideSession(host, {
          ...envelope,
          type: "createSelectionSideSession",
          payload: {
            firstInput: { text: replacement.text, modelSelection: payload.modelSelection },
          },
        });
        return { result, leaseTransferred: false };
      }
      default:
        try {
          await startCanonicalIntent(
            host,
            record,
            envelope,
            editTarget,
            replacement.canonicalText,
            attachmentRefs,
            attachments,
            {
              requireIdle: Boolean(foregroundPromotionLeaseId),
              displayText:
                replacement.kind === "sendGoalCommand" ? replacement.displayText : undefined,
              foregroundPromotionLeaseId,
              preparedIntent,
            },
          );
        } catch (error) {
          if (
            replacement.kind !== "sendText" ||
            !(error instanceof V4PromptRejectedError) ||
            error.reasonCode !== "activePrompt"
          )
            throw error;
          // The durable branch cut has already happened; keep the replacement input if the legacy admission race occurs.
          host.logger?.warn?.("v4 editUserQuery admission recovered by queue", {
            reason: error.message,
            sessionId: record.app.sessionId,
            targetRowId: payload.target.rowId,
          });
          await startCanonicalIntent(
            host,
            record,
            envelope,
            editTarget,
            replacement.canonicalText,
            attachmentRefs,
            attachments,
            { requireQueue: true },
          );
        }
        return { leaseTransferred: replacement.kind === "sendGoalCommand" };
    }
  }
  return { kind: replacement.kind, attachmentCount: attachmentRefs?.length ?? 0, execute };
}
