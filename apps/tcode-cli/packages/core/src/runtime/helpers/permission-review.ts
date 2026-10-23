import { CoreErrorType, createCoreError, isCoreError, createChildTraceContext, modelMessageContentToText, runWithModelInvocationContext, traceContextToLogContext, type SessionEvent } from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import type { ToolPermissionReviewer } from "../../tool/executor/types.js";
import { createPermissionReviewMessages, parsePermissionReviewResult, PERMISSION_REVIEW_SCHEMA } from "../../permission/model-review.js";
import { auxiliaryModelOptions } from "../../model/auxiliary-model-options.js";
import { accumulateWorkspaceGenerateTextStream } from "../methods/workspace-generate-text-accumulate.js";
import { createRefreshRuntimeHeadersBeforeModelAttempt } from "../methods/model-runtime-headers.js";
import { recordModelUsageFact } from "../methods/usage-observability.js";

const REVIEW_TIMEOUT_MS = 45_000;
const MAX_USER_REQUEST_LENGTH = 16_000;

/**
 * 代审不创建新的 Agent 或会话，也不改变会话模型。执行器传入本回合实际句柄，
 * 这里只绑定辅助预算，并复用原模型的请求准入、认证刷新和本地用量事实。
 */
export function createRuntimePermissionReviewer(runtime: AgentRuntimeInternal): ToolPermissionReviewer {
  return async (input) => {
    if (!input.model) return { decision: "ask", reason: "本次调用缺少可用的会话模型。" };
    const userRequest = latestRealUserRequest(runtime);
    if (!userRequest || userRequest.length > MAX_USER_REQUEST_LENGTH)
      return { decision: "ask", reason: "缺少完整且有界的真实用户请求，请人工确认。" };
    const turnId = runtime.activeTurn?.turnId;
    const model = input.model.bind(auxiliaryModelOptions(input.model));
    const traceContext = createChildTraceContext(input.traceContext, { attributes: { querySource: "permission_review", toolName: input.toolName } });
    const timeout = AbortSignal.timeout(REVIEW_TIMEOUT_MS);
    const abortSignal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
    const events: SessionEvent[] = [];
    const startedAt = Date.now();
    let recorded = false;
    try {
      const result = await waitForReview(runWithModelInvocationContext({
        metadata: traceContextToLogContext(traceContext), modelCall: { operation: "tool_internal_model_call" },
        statusSink: runtime.createModelStatusSink(traceContext, events), traceContext,
        refreshRuntimeHeadersBeforeAttempt: createRefreshRuntimeHeadersBeforeModelAttempt(runtime, { abortSignal, model, traceContext }),
      }, () => accumulateWorkspaceGenerateTextStream(model.streamText({
        messages: createPermissionReviewMessages(input, userRequest), tools: [], abortSignal,
        ...(model.properties.supportsJsonSchemaOutput ? { responseJsonSchema: PERMISSION_REVIEW_SCHEMA } : {}),
      }))), abortSignal);
      await recordModelUsageFact(runtime, { events, model, networkEventStartIndex: 0, querySource: "permission_review", result, startedAt, status: "completed", toolCallCount: result.toolCalls?.length ?? 0, traceContext });
      recorded = true;
      abortSignal.throwIfAborted();
      // 回合已结束或被替换时，迟到的模型结论没有权利批准后续回合的工具。
      if (runtime.activeTurn?.turnId !== turnId) throw createCoreError(CoreErrorType.ToolCancelled, "代审所属回合已结束或变化", { recoverable: true });
      if (result.finishReason !== "stop" || result.toolCalls?.length) return { decision: "ask", reason: "模型未返回完整的独立代审结果。" };
      return parsePermissionReviewResult(result.text);
    } catch (error) {
      // 一个真实模型请求只记一次用量；结果解析失败仍是已经完成的模型请求，不重复记为网络失败。
      if (!recorded) await recordModelUsageFact(runtime, { error, events, model, networkEventStartIndex: 0, querySource: "permission_review", startedAt, status: input.signal?.aborted ? "cancelled" : "error", traceContext });
      input.signal?.throwIfAborted();
      if (isCoreError(error) && error.type === CoreErrorType.ToolCancelled) throw error;
      return { decision: "ask", reason: "模型代审暂不可用，请人工确认本次操作。" };
    }
  };
}

/** 模型适配器即使未及时响应取消，也必须在明确的截止时间结束代审等待，不能继续执行迟到结论。 */
async function waitForReview<T>(request: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  let abort: (() => void) | undefined;
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    })]);
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
  }
}

/** 只接受明确标记的真实用户消息；工具、网页、Hook 与兼容合成消息均不构成授权。 */
function latestRealUserRequest(runtime: AgentRuntimeInternal): string | undefined {
  const entries = runtime.messageHistory.borrowReadOnlyRuntimeEntries();
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]!;
    if (entry.kind !== "attachment" && entry.message.role === "user" && entry.metadata?.source === "real_user" && !entry.message.toolCallId && !entry.message.toolName)
      return modelMessageContentToText(entry.message.content).trim() || undefined;
  }
  return undefined;
}
