// edit/retry 的 canonical intent 重发原语：截断后将解析出的原始意图（或本次编辑覆盖配置）重新发起为新轮。
import type { CommandEnvelope, CommandPayloadMap } from "@tcode/shared/tcode-protocol-v4";
import type { mapAttachmentRefsToTurnAttachments } from "../attachment-refs.js";
import { resolveSubmittedExecutionState } from "../input-admission.js";
import { inputIntentMetadataFromCanonical } from "../input-intent.js";
import { preflightPromptTurn, startPreflightedPromptTurn } from "../prompt-turn.js";
import { createModelExecutionContext } from "../../../tcode-protocol/model-execution.js";
import type { V4CommandCoreHost, V4SessionRecordView } from "../types.js";
import { applyGoalCommand } from "./goal-compact.js";
import type { ConversationEditTarget } from "../../product-projection.js";

const EDIT_QUEUE_FALLBACK_REASON = "edit.admissionRace";

export function stableAttachmentRefs(editTarget: ConversationEditTarget) {
  return editTarget.intent.attachments?.flatMap((attachment) =>
    attachment.ref ? [{ ...attachment, ref: attachment.ref }] : [],
  );
}

function buildCanonicalIntent(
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
  const intent = inputIntentMetadataFromCanonical(
    envelope,
    {
      ...editTarget.intent,
      conversationQuotes: editPayload?.conversationQuotes ?? editTarget.intent.conversationQuotes,
      modelSelection: editPayload?.modelSelection ?? editTarget.intent.modelSelection,
      mode: editPayload?.mode ?? editTarget.intent.mode,
      planEnabled: editPayload?.planEnabled ?? editTarget.intent.planEnabled,
      attachmentRefs,
    },
    text,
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
): Promise<void> {
  if (editTarget.intent.kind === "sendGoalCommand") return;
  const editPayload =
    envelope.type === "editUserQuery"
      ? (envelope.payload as CommandPayloadMap["editUserQuery"])
      : undefined;
  const intent = buildCanonicalIntent(record, envelope, editTarget, text, attachmentRefs, false);
  await preflightPromptTurn(host, record, {
    content: text,
    inputId: envelope.commandId,
    intent,
    ...(editPayload?.modelExecution
      ? { modelExecution: createModelExecutionContext(editPayload.modelExecution) }
      : {}),
    ...(attachments ? { attachments } : {}),
  });
}

export async function startCanonicalIntent(
  host: V4CommandCoreHost,
  record: V4SessionRecordView,
  envelope: CommandEnvelope,
  editTarget: ConversationEditTarget,
  text: string,
  attachmentRefs: ReturnType<typeof stableAttachmentRefs>,
  attachments: Awaited<ReturnType<typeof mapAttachmentRefsToTurnAttachments>>,
  options?: { requireQueue?: boolean },
): Promise<void> {
  const requireQueue = options?.requireQueue === true;
  const editPayload =
    envelope.type === "editUserQuery"
      ? (envelope.payload as CommandPayloadMap["editUserQuery"])
      : undefined;
  const intent = buildCanonicalIntent(
    record,
    envelope,
    editTarget,
    text,
    attachmentRefs,
    requireQueue,
  );
  if (editTarget.intent.kind === "sendGoalCommand") {
    await applyGoalCommand(host, record, {
      inputId: envelope.commandId,
      objective: text,
      intent,
    });
    return;
  }
  const started = await startPreflightedPromptTurn(host, record, {
    content: text,
    inputId: envelope.commandId,
    intent,
    ...(requireQueue
      ? { requireQueue: true }
      : editPayload?.modelExecution
        ? { modelExecution: createModelExecutionContext(editPayload.modelExecution) }
        : {}),
    ...(attachments ? { attachments } : {}),
  });
  if (requireQueue && started.admission.kind !== "queued") {
    throw new Error("edited input was not admitted to the queue");
  }
}
