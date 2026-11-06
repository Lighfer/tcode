import { ModelErrorCode, type ModelUsage } from "@tcode/contracts";
import { AiSdkModelAdapterError } from "./errors.js";
const CONTEXT_LIMIT_FINISH_REASONS = new Set([
  "context_exceeded",
  "context_length_exceeded",
  "context_window_exceeded",
  "model_context_exceeded",
  "model_context_window_exceeded",
  "prompt_too_long",
]);

const EMPTY_COMPLETION_RETRY_EXCLUSIONS = new Set([
  ...CONTEXT_LIMIT_FINISH_REASONS,
  "refusal",
  "content-filter",
  "content_filter",
  "sensitive",
]);

export function createEmptyContextExceededError(input: {
  finishReason?: string;
  rawFinishReason?: unknown;
  hasAssistantContent: boolean;
  toolCallCount: number;
  usage?: ModelUsage;
}): AiSdkModelAdapterError | undefined {
  // 只转换无有效输出的明确超窗；任何 partial 都保留给原调用方，不能迁移 Core 的续写策略。
  if (input.hasAssistantContent || input.toolCallCount > 0) return undefined;
  if (
    ![input.finishReason, input.rawFinishReason].some(
      (reason) =>
        typeof reason === "string" && CONTEXT_LIMIT_FINISH_REASONS.has(reason.trim().toLowerCase()),
    )
  )
    return undefined;
  // 在成功终态前走既有失败链，避免无效 Continue 和遗留的成功请求身份；已报告用量随失败结算。
  return new AiSdkModelAdapterError(
    ModelErrorCode.ModelContextExceeded,
    "模型请求超出了供应商上下文窗口。",
    {
      usage: input.usage,
      context: { finishReason: input.finishReason, rawFinishReason: input.rawFinishReason },
    },
  );
}

function excludesEmptyCompletionRetry(value: unknown): boolean {
  return (
    typeof value === "string" && EMPTY_COMPLETION_RETRY_EXCLUSIONS.has(value.trim().toLowerCase())
  );
}

export function isZeroOutputModelCompletion(input: {
  finishReason?: string;
  rawFinishReason?: unknown;
  reasoningLength: number;
  textLength: number;
  toolCallCount: number;
  usage?: ModelUsage;
}): boolean {
  // 上下文超限、拒绝和内容过滤已有明确原因；此前零输出会先被原样重试。
  // 这三类结果直接交给 core；普通输出额度和其他原因保持现有空响应重试边界。
  if (
    excludesEmptyCompletionRetry(input.finishReason) ||
    excludesEmptyCompletionRetry(input.rawFinishReason)
  ) {
    return false;
  }
  return (
    input.finishReason !== undefined &&
    input.reasoningLength === 0 &&
    isSuspiciousModelCompletion({
      finishReason: input.finishReason,
      textLength: input.textLength,
      toolCallCount: input.toolCallCount,
      usage: input.usage,
    })
  );
}

export function isSuspiciousModelCompletion(input: {
  finishReason?: string;
  textLength: number;
  toolCallCount: number;
  usage?: ModelUsage;
}): boolean {
  return (
    input.textLength === 0 &&
    input.toolCallCount === 0 &&
    isNonStopFinish(input.finishReason) &&
    isZeroUsage(input.usage)
  );
}

function isNonStopFinish(finishReason?: string): boolean {
  const normalized = finishReason?.trim().toLowerCase();
  return normalized !== "stop" && normalized !== "tool-calls" && normalized !== "tool_calls";
}

function isZeroUsage(usage?: ModelUsage): boolean {
  if (!usage) return true;
  const serverToolUse =
    (usage.serverToolUse?.webSearchRequests ?? 0) + (usage.serverToolUse?.webFetchRequests ?? 0);
  if (serverToolUse > 0) return false;
  const total =
    usage.totalTokens ??
    (usage.inputTokens ?? 0) +
      (usage.outputTokens ?? 0) +
      (usage.cacheReadTokens ?? 0) +
      (usage.cacheWriteTokens ?? 0) +
      (usage.reasoningTokens ?? 0);
  return total === 0;
}
