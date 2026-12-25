import type {
  TurnInputIntentMetadata,
  BackgroundResultOriginMeta,
  WorkflowLaunchMeta,
} from "@tcode/contracts";
import type { CanonicalConversationFactBase, CanonicalTurnAttachment } from "./event-normalizer.js";
export interface CanonicalUserIntentFact extends CanonicalConversationFactBase {
  inputOrigin?: TurnInputIntentMetadata["inputOrigin"];
  conversationQuotes?: TurnInputIntentMetadata["conversationQuotes"];
  workMode?: TurnInputIntentMetadata["workMode"];
  source?: TurnInputIntentMetadata["source"];
  outputStyleSnapshot?: TurnInputIntentMetadata["outputStyleSnapshot"];
  semanticKind: "userIntent";
  visibility: "visible" | "modelOnly";
  origin:
    | "realUser"
    | "backgroundResult"
    | "goalContinuation"
    | "mailbox"
    | "synthetic"
    | "workflowLaunch";
  input: string;
  intentText: string;
  intentKind: "sendText" | "sendGoalCommand";
  genUiContext?: TurnInputIntentMetadata["genUiContext"];
  turnNumber: number;
  executionKind: "agent" | "controlOnly";
  turnHeaderOrigin:
    | "userInput"
    | "backgroundResult"
    | "goalContinuation"
    | "editRerun"
    | "workflowLaunch";
  originMeta?: BackgroundResultOriginMeta;
  /**
   * 中枢直接启动已保存工作流的启动轮元数据（`inputSource === "workflow_launch"` 时在场）。
   * 活投影据它在 turnHeader / userInput 两行上画启动卡；与消息 metadata 里的同一份对齐（冷热同形）。
   */
  workflowLaunch?: WorkflowLaunchMeta;
  /** `input` 从此下标起是引擎附加文本。 */
  epilogueStart?: number;
  sourceCommandId?: string;
  foregroundExecutionId?: string;
  clientId?: string;
  attachments?: readonly CanonicalTurnAttachment[];
  queueItemId?: string;
  admissionSeq?: number;
  admittedAt?: number;
  requestedDelivery?: "auto" | "startNow" | "queue" | "guide";
  admittedDelivery?: "startNow" | "queue" | "guide";
  sharedContextRefs?: readonly { kind: "shared_context_import"; context_id: string }[];
  fallbackReasonCode?: string;
  modelSelection?: TurnInputIntentMetadata["modelSelection"];
  mode?: TurnInputIntentMetadata["mode"];
  planEnabled?: boolean;
  provenance?: {
    sourceCommandId: string;
    queueItemId?: string;
    clientId?: string;
  };
}

/** 编辑与重试指向同一份原始输入事实，不能从当前会话设置重建。 */
export interface ConversationEditTarget {
  entityId: string;
  productTurnId: string;
  transcriptMessageId: string;
  coveredByStableCompact: boolean;
  intent: {
    inputOrigin?: TurnInputIntentMetadata["inputOrigin"];
    conversationQuotes?: TurnInputIntentMetadata["conversationQuotes"];
    workMode?: TurnInputIntentMetadata["workMode"];
    source?: TurnInputIntentMetadata["source"];
    outputStyleSnapshot?: TurnInputIntentMetadata["outputStyleSnapshot"];
    kind: "sendText" | "sendGoalCommand";
    text: string;
    sourceCommandId?: string;
    clientId?: string;
    attachments?: CanonicalUserIntentFact["attachments"];
    queueItemId?: string;
    admissionSeq?: number;
    admittedAt?: number;
    requestedDelivery?: "auto" | "startNow" | "queue" | "guide";
    admittedDelivery?: "startNow" | "queue" | "guide";
    fallbackReasonCode?: string;
    genUiContext?: TurnInputIntentMetadata["genUiContext"];
    sharedContextRefs?: TurnInputIntentMetadata["sharedContextRefs"];
    modelSelection?: TurnInputIntentMetadata["modelSelection"];
    mode?: TurnInputIntentMetadata["mode"];
    planEnabled?: boolean;
    provenance?: CanonicalUserIntentFact["provenance"];
  };
}
