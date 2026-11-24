import type {
  RuntimeInputPresentation,
  ModelCacheControl,
  ModelMessageContent,
  Model,
  ModelReasoningContentBlock,
  TokenUsageInfo,
} from "@tcode/contracts";
import type { AgentListingDelta } from "./agent-listing-metadata.js";
import type { EnvironmentAnnouncement } from "../context/sections/env-info.js";
import type { InstructionAnnouncement } from "../context/types.js";
import type { SystemReminderSource } from "../system-reminder/source.js";
// Tool call from model (simple type, no brand)
export interface ToolCallInput {
  id: string;
  name: string;
  input: unknown;
  /** 本次响应内的块到达序号。 */
  blockIndex?: number;
}

export type ReasoningContentInput = ModelReasoningContentBlock;

export interface ModelInputMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: ModelMessageContent;
  cacheControl?: ModelCacheControl;
  toolCalls?: ToolCallInput[];
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  providerId?: Model["providerId"];
  modelId?: Model["modelId"];
  /** 签名修复后成功的请求产出的 assistant；它之前的已签名 reasoning 不再回放。 */
  signedReasoningReset?: boolean;
}

export type RuntimeMessageSource =
  | SystemReminderSource
  | "shared_context"
  | "real_user"
  | "legacy_synthetic"
  | "interrupt_marker";

export interface RuntimeMessageMetadata {
  source: RuntimeMessageSource;
  agentListingDelta?: AgentListingDelta;
  environment?: EnvironmentAnnouncement;
  /** context_prefix 公告了哪些指令文件；之后的请求据此判断是否追加增量。 */
  instructions?: InstructionAnnouncement;
  /** 压缩摘要的分组事实；只用于输入排序，不发送给模型。 */
  compactBoundary?: { boundaryId: string };
  inputPresentation?: RuntimeInputPresentation;
}

export interface RuntimeMessageMessageEntry {
  /** 同一持久化 assistant 拆出的轮次共用此 compact 分组键，不发给模型。 */
  compactGroupKey?: string;
  kind?: "message";
  message: ModelInputMessage;
  metadata?: RuntimeMessageMetadata;
  /** 已提交 assistant 自己的 provider tokens；不会发送到 provider。 */
  tokens?: TokenUsageInfo;
  /** 仅在当前 query 内生效；不得进入 canonical history 或 Session persistence。 */
  queryScope?: "output_token_continuation";
}

export interface RuntimeAttachmentEntry {
  kind: "attachment";
  content: string;
  cacheControl?: ModelCacheControl;
  metadata: RuntimeMessageMetadata;
}

export type RuntimeMessageEntry = RuntimeMessageMessageEntry | RuntimeAttachmentEntry;
