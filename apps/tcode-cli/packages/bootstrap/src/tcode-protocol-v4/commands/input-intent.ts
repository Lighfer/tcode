import { PLUGIN_DISCOVERY_INPUT, type TurnInputIntentMetadata } from "@tcode/contracts";
import type { ModelSelection } from "@tcode/shared";
import type { AttachmentRef, CommandEnvelope, QueueItem } from "@tcode/shared/tcode-protocol-v4";
import type { SubmissionMode } from "@tcode/shared/tcode-protocol-v4";
import { commandAdmissionOf } from "./executor.js";
import { matchesPermissionModeSelection } from "@tcode/shared/tcode-protocol-v4";

interface CanonicalCommandIntent {
  inputOrigin?: TurnInputIntentMetadata["inputOrigin"];
  conversationQuotes?: TurnInputIntentMetadata["conversationQuotes"];
  workMode?: TurnInputIntentMetadata["workMode"];
  outputStyleSnapshot?: TurnInputIntentMetadata["outputStyleSnapshot"];
  source?: TurnInputIntentMetadata["source"];
  kind: "sendText" | "sendGoalCommand";
  text: string;
  modelSelection?: ModelSelection;
  mode?: SubmissionMode;
  planEnabled?: boolean;
  sourceCommandId?: string;
  clientId?: string;
  queueItemId?: string;
  requestedDelivery?: TurnInputIntentMetadata["requestedDelivery"];
  admittedDelivery?: TurnInputIntentMetadata["admittedDelivery"];
  fallbackReasonCode?: string;
  attachmentRefs?: readonly AttachmentRef[];
  sharedContextRefs?: TurnInputIntentMetadata["sharedContextRefs"];
  provenance?: TurnInputIntentMetadata["provenance"];
}

export function inputIntentMetadata(
  envelope: CommandEnvelope,
  options: {
    inputOrigin?: TurnInputIntentMetadata["inputOrigin"];
    conversationQuotes?: TurnInputIntentMetadata["conversationQuotes"];
    text: string;
    requestedDelivery: TurnInputIntentMetadata["requestedDelivery"];
    admittedDelivery?: TurnInputIntentMetadata["admittedDelivery"];
    fallbackReasonCode?: string;
    attachmentRefs?: readonly AttachmentRef[];
    modelSelection?: ModelSelection;
    mode?: SubmissionMode;
    planEnabled?: boolean;
    workMode?: TurnInputIntentMetadata["workMode"];
    sharedContextRefs?: TurnInputIntentMetadata["sharedContextRefs"];
  },
): TurnInputIntentMetadata {
  const admission = commandAdmissionOf(envelope);
  return {
    ...(envelope.pluginDiscoveryUi === true ? { [PLUGIN_DISCOVERY_INPUT]: true as const } : {}),
    ...((envelope.inputOrigin ?? options.inputOrigin)
      ? { inputOrigin: envelope.inputOrigin ?? options.inputOrigin }
      : {}),
    ...(options.conversationQuotes
      ? { conversationQuotes: structuredClone(options.conversationQuotes) }
      : {}),
    sourceCommandId: envelope.commandId,
    queueItemId: admission.queueItemId,
    clientId: envelope.clientId || "cli",
    kind:
      envelope.type === "compact"
        ? "compact"
        : envelope.type === "sendGoalCommand"
          ? "sendGoalCommand"
          : "sendText",
    // live intent 过去只带 kind/来源，projection 只能回退可见 command 文案；
    // goal 的 displayText（如 `/GoAl replace X`）不是 runtime 已解析的 canonical objective。
    text: options.text,
    ...(() => {
      const payload = envelope.payload as {
        source?: TurnInputIntentMetadata["source"];
        firstInput?: { source?: TurnInputIntentMetadata["source"] };
      };
      const source =
        envelope.type === "createSession" ? payload.firstInput?.source : payload.source;
      return source ? { source: structuredClone(source) } : {};
    })(),
    ...(() => {
      const payload = envelope.payload as {
        outputStyleSnapshot?: TurnInputIntentMetadata["outputStyleSnapshot"];
        firstInput?: { outputStyleSnapshot?: TurnInputIntentMetadata["outputStyleSnapshot"] };
      };
      const snapshot =
        envelope.type === "createSession"
          ? payload.firstInput?.outputStyleSnapshot
          : payload.outputStyleSnapshot;
      return snapshot === undefined
        ? {}
        : { outputStyleSnapshot: snapshot === null ? null : { ...snapshot } };
    })(),
    ...(options.modelSelection ? { modelSelection: options.modelSelection } : {}),
    ...(options.mode ? { mode: options.mode } : {}),
    ...(options.planEnabled !== undefined ? { planEnabled: options.planEnabled } : {}),
    ...(() => {
      const payload = envelope.payload as {
        permissionModeSelection?: TurnInputIntentMetadata["permissionModeSelection"];
        firstInput?: {
          permissionModeSelection?: TurnInputIntentMetadata["permissionModeSelection"];
        };
      };
      const choice =
        envelope.type === "createSession"
          ? payload.firstInput?.permissionModeSelection
          : payload.permissionModeSelection;
      return matchesPermissionModeSelection({ ...options, permissionModeSelection: choice })
        ? { permissionModeSelection: structuredClone(choice!) }
        : {};
    })(),
    ...(options.workMode ? { workMode: options.workMode } : {}),
    admissionSeq: admission.admissionSeq,
    admittedAt: admission.admittedAt,
    requestedDelivery: options.requestedDelivery,
    admittedDelivery:
      options.admittedDelivery ??
      (options.requestedDelivery === "guide"
        ? "guide"
        : options.requestedDelivery === "queue"
          ? "queue"
          : "startNow"),
    ...(options.fallbackReasonCode ? { fallbackReasonCode: options.fallbackReasonCode } : {}),
    ...(options.attachmentRefs ? { attachmentRefs: [...options.attachmentRefs] } : {}),
    ...(options.sharedContextRefs ? { sharedContextRefs: [...options.sharedContextRefs] } : {}),
  };
}

/** edit/retry 以新 commandId 重建，但保留原 canonical kind/delivery/cause。 */
export function inputIntentMetadataFromCanonical(
  envelope: CommandEnvelope,
  canonical: CanonicalCommandIntent,
  text = canonical.text,
): TurnInputIntentMetadata {
  const admission = commandAdmissionOf(envelope);
  const originalSourceCommandId =
    canonical.provenance?.sourceCommandId ?? canonical.sourceCommandId;
  return {
    ...(envelope.pluginDiscoveryUi === true ? { [PLUGIN_DISCOVERY_INPUT]: true as const } : {}),
    ...((envelope.inputOrigin ?? canonical.inputOrigin)
      ? { inputOrigin: envelope.inputOrigin ?? canonical.inputOrigin }
      : {}),
    ...(canonical.conversationQuotes
      ? { conversationQuotes: structuredClone(canonical.conversationQuotes) }
      : {}),
    sourceCommandId: envelope.commandId,
    queueItemId: admission.queueItemId,
    clientId: envelope.clientId || canonical.clientId || "cli",
    kind: canonical.kind,
    text,
    ...(canonical.workMode ? { workMode: canonical.workMode } : {}),
    ...(canonical.source ? { source: structuredClone(canonical.source) } : {}),
    ...(canonical.outputStyleSnapshot !== undefined
      ? {
          outputStyleSnapshot:
            canonical.outputStyleSnapshot === null ? null : { ...canonical.outputStyleSnapshot },
        }
      : {}),
    ...(canonical.modelSelection ? { modelSelection: canonical.modelSelection } : {}),
    ...(canonical.mode ? { mode: canonical.mode } : {}),
    ...(canonical.planEnabled !== undefined ? { planEnabled: canonical.planEnabled } : {}),
    admissionSeq: admission.admissionSeq,
    admittedAt: admission.admittedAt,
    requestedDelivery: canonical.requestedDelivery ?? "startNow",
    admittedDelivery: canonical.admittedDelivery ?? "startNow",
    ...(canonical.fallbackReasonCode ? { fallbackReasonCode: canonical.fallbackReasonCode } : {}),
    ...(canonical.attachmentRefs ? { attachmentRefs: [...canonical.attachmentRefs] } : {}),
    ...(canonical.sharedContextRefs ? { sharedContextRefs: [...canonical.sharedContextRefs] } : {}),
    ...(originalSourceCommandId
      ? {
          provenance: canonical.provenance ?? {
            sourceCommandId: originalSourceCommandId,
            ...(canonical.queueItemId ? { queueItemId: canonical.queueItemId } : {}),
            ...(canonical.clientId ? { clientId: canonical.clientId } : {}),
          },
        }
      : {}),
  };
}

/** sendQueuedNow 只能转换原 QueueItem，禁止用 promotion commandId 重建来源。 */
export function inputIntentMetadataFromQueueItem(
  item: QueueItem,
  canonicalText: string,
): TurnInputIntentMetadata {
  return {
    ...(item.inputOrigin ? { inputOrigin: item.inputOrigin } : {}),
    ...(item.conversationQuotes
      ? { conversationQuotes: structuredClone(item.conversationQuotes) }
      : {}),
    sourceCommandId: item.sourceCommandId,
    queueItemId: item.queueItemId,
    clientId: item.clientId,
    kind: item.kind,
    text: canonicalText,
    ...(item.workMode ? { workMode: item.workMode } : {}),
    ...(item.source ? { source: structuredClone(item.source) } : {}),
    ...(item.outputStyleSnapshot !== undefined
      ? {
          outputStyleSnapshot:
            item.outputStyleSnapshot === null ? null : { ...item.outputStyleSnapshot },
        }
      : {}),
    ...(item.modelSelection ? { modelSelection: item.modelSelection } : {}),
    ...(item.mode ? { mode: item.mode } : {}),
    ...(item.planEnabled !== undefined ? { planEnabled: item.planEnabled } : {}),
    ...(item.permissionModeSelection
      ? { permissionModeSelection: { ...item.permissionModeSelection } }
      : {}),
    admissionSeq: item.order.admissionSeq,
    admittedAt: item.admittedAt,
    requestedDelivery: item.delivery.requested,
    admittedDelivery: item.delivery.admitted,
    ...(item.order.queuePosition !== undefined ? { queuePosition: item.order.queuePosition } : {}),
    ...(item.delivery.fallbackReasonCode
      ? { fallbackReasonCode: item.delivery.fallbackReasonCode }
      : {}),
    attachmentRefs: item.attachments,
    ...(item.sharedContextRefs ? { sharedContextRefs: [...item.sharedContextRefs] } : {}),
    // 提升只改变调度状态；重试／编辑原始输入的来源关联不能在此丢失。
    ...(item.provenance ? { provenance: { ...item.provenance } } : {}),
  };
}
