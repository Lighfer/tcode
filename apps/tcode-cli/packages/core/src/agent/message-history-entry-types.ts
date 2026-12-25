import type {
  RuntimeInputPresentation,
  ModelCacheControl,
  ModelCallWrapper,
  ModelMessageContent,
  Model,
  ModelReasoningContentBlock,
  TokenUsageInfo,
  ToolSearchAnnouncement,
  ToolSearchDelivery,
  ToolSearchMcpDelta,
} from "@tcode/contracts";
import type { AgentListingDelta } from "./agent-listing-metadata.js";
import type { EnvironmentAnnouncement } from "../context/sections/env-info.js";
import type { InstructionAnnouncement } from "../context/types.js";
import type { SkillsListingDelta } from "../skills/listing-metadata.js";
import type { SystemReminderSource } from "../system-reminder/source.js";
// Tool call from model (simple type, no brand)
export interface ToolCallInput {
  modelCallWrapper?: ModelCallWrapper;
  id: string;
  name: string;
  input: unknown;
  /** 本次响应内的块到达序号。 */
  blockIndex?: number;
  /** 只含 google 命名空间的签名回放数据，语义同 ModelToolCall.providerReplay。 */
  providerReplay?: Record<string, unknown>;
}

export type ReasoningContentInput = ModelReasoningContentBlock;

export interface ModelInputMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: ModelMessageContent;
  cacheControl?: ModelCacheControl;
  toolCalls?: ToolCallInput[];
  toolCallId?: string;
  toolName?: string;
  modelCallWrapper?: ModelCallWrapper;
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
  | "interrupt_marker"
  | "output_token_continuation";

export interface RuntimeMessageMetadata {
  source: RuntimeMessageSource;
  agentListingDelta?: AgentListingDelta;
  environment?: EnvironmentAnnouncement;
  /** context_prefix 公告了哪些指令文件；之后的请求据此判断是否追加增量。 */
  instructions?: InstructionAnnouncement;
  /** 压缩摘要的分组事实；只用于输入排序，不发送给模型。 */
  compactBoundary?: { boundaryId: string; preCompactDiscoveredTools?: readonly string[] };
  toolSearchAnnouncement?: ToolSearchAnnouncement;
  /** 公告 removedNames 中仍在 registry、只因本轮限制隐藏的名称。 */
  toolSearchHiddenNames?: readonly string[];
  toolSearchMcpDelta?: ToolSearchMcpDelta;
  skillsListingDelta?: SkillsListingDelta;
  inputPresentation?: RuntimeInputPresentation;
  genUiState?: string;
}

export interface RuntimeMessageMessageEntry {
  /** 实际交付定义的内部记录，仅随有效 assistant 提交，不进入 provider 消息。 */
  toolSearchDelivery?: ToolSearchDelivery;
  /** 同一持久化 assistant 拆出的轮次共用此 compact 分组键，不发给模型。 */
  compactGroupKey?: string;
  kind?: "message";
  message: ModelInputMessage;
  metadata?: RuntimeMessageMetadata;
  /** 已提交 assistant 自己的 provider tokens；不会发送到 provider。 */
  tokens?: TokenUsageInfo;
  /** 仅在当前 query 内生效；不得进入 canonical history 或 Session persistence。 */
  queryScope?: "output_token_continuation";
  /** 条目进入历史的时间（毫秒），不发送到 provider。 */
  time?: number;
}

export interface RuntimeAttachmentEntry {
  kind: "attachment";
  content: string;
  cacheControl?: ModelCacheControl;
  metadata: RuntimeMessageMetadata;
  /** 条目进入历史的时间（毫秒），静默提醒按它计时，不发送到 provider。 */
  time?: number;
}

export type RuntimeMessageEntry = RuntimeMessageMessageEntry | RuntimeAttachmentEntry;
