import { traceContextToLogContext } from "../deps.js";
import type { ToolCallId, TraceContext } from "../deps.js";
import type { RunModelTextRequestOptions } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { createModelStreamingEventQueue } from "./model-streaming-event-queue.js";
import {
  TOOL_INPUT_STREAM_DELTA_FALLBACK_FLUSH_CHARS,
  hasToolInputLineBreak,
} from "./tool-input-stream-buffer.js";
import {
  finishProviderToolCard,
  persistProviderToolRoundContent,
  providerToolOutputText,
  settleUnfinishedProviderToolCards,
  startProviderToolCard,
  type ProviderToolRound,
} from "../provider-tool-rounds/contract.js";

/** 管理单次流式模型请求的事件队列、背压排空与工具参数增量缓冲。 */
export function createModelStreamDeltaDispatcher(
  runtime: AgentRuntimeInternal,
  options: RunModelTextRequestOptions,
) {
  const toolInputDeltaBuffers = new Map<ToolCallId, string>();
  const streamingEventQueue = createModelStreamingEventQueue({
    events: options.events,
    runtime,
    traceContext: options.traceContext,
  });

  const enqueue = async (payload: Parameters<typeof streamingEventQueue.enqueue>[0]) => {
    streamingEventQueue.enqueue(payload);
    await streamingEventQueue.maybeApplyBackpressure();
  };

  const enqueueAndDrain = async (payload: Parameters<typeof streamingEventQueue.enqueue>[0]) => {
    streamingEventQueue.enqueue(payload);
    await streamingEventQueue.drain();
  };

  const flushToolInputDelta = async (toolCallId: ToolCallId) => {
    const delta = toolInputDeltaBuffers.get(toolCallId);
    if (!delta) return;
    toolInputDeltaBuffers.delete(toolCallId);
    runtime.logger?.debug("Model streaming tool input delta flushed", {
      ...traceContextToLogContext(options.traceContext),
      deltaLength: delta.length,
      event: "model.streaming.tool_input_delta.flush",
      module: "core.runtime",
      toolCallId,
    });
    await enqueue({
      assistantMessageId: options.assistantMessageId,
      delta,
      done: false,
      kind: "tool_input_delta",
      toolCallId,
    });
  };

  const flushAllToolInputDeltas = async () => {
    for (const toolCallId of Array.from(toolInputDeltaBuffers.keys())) {
      await flushToolInputDelta(toolCallId);
    }
  };

  const appendToolInputDelta = async (toolCallId: ToolCallId, delta: string) => {
    if (!delta) return;
    const next = `${toolInputDeltaBuffers.get(toolCallId) ?? ""}${delta}`;
    toolInputDeltaBuffers.set(toolCallId, next);
    if (
      hasToolInputLineBreak(next) ||
      next.length >= TOOL_INPUT_STREAM_DELTA_FALLBACK_FLUSH_CHARS
    ) {
      // 实验原因：Write/Edit 的行数体验依赖 content 换行尽快到 UI。
      // 这里遇到真实/JSON 转义换行就 flush，同时保留超长单行兜底，
      // 避免没有换行的参数一直缓冲到 tool_input_end。
      await flushToolInputDelta(toolCallId);
    }
  };

  const enqueueKind = (
    kind:
      | "start"
      | "text_start"
      | "text_delta"
      | "text_end"
      | "reasoning_start"
      | "reasoning_delta"
      | "reasoning_end",
    delta = "",
  ) =>
    enqueue({
      assistantMessageId: options.assistantMessageId,
      delta,
      done: false,
      kind,
    });

  return {
    appendToolInputDelta,
    clearToolInputBuffer: (toolCallId: ToolCallId) => {
      toolInputDeltaBuffers.delete(toolCallId);
    },
    drain: () => streamingEventQueue.drain(),
    enqueue,
    enqueueAndDrain,
    enqueueKind,
    flushAllToolInputDeltas,
    flushToolInputDelta,
  };
}

/** 在流结束或失败收尾阶段结算未闭合的服务端工具卡片，并隔离收口日志异常。 */
export async function settleProviderToolCardsSafely(
  runtime: AgentRuntimeInternal,
  context: Parameters<typeof settleUnfinishedProviderToolCards>[1],
  rounds: readonly ProviderToolRound[],
  startedAt: ReadonlyMap<string, number>,
  traceContext: TraceContext,
  publishStreamSnapshot: () => void,
  onError?: boolean,
): Promise<void> {
  if (!onError) {
    if (await settleUnfinishedProviderToolCards(runtime, context, [...rounds], startedAt)) {
      publishStreamSnapshot();
    }
    return;
  }
  await settleUnfinishedProviderToolCards(runtime, context, [...rounds], startedAt).then(
    (settled) => settled && publishStreamSnapshot(),
    (settleError) =>
      runtime.logger?.warn("模型流失败后未能结算服务端工具卡片", {
        ...traceContextToLogContext(traceContext),
        event: "model.runtime.stream.provider_tool_settle_failed",
        module: "core.runtime",
        error: settleError instanceof Error ? settleError.message : String(settleError),
      }),
  );
}

/** 输出模型流式工具生命周期调试日志，附带统一的 trace 上下文与 module 标签。 */
export function logModelStreamToolEvent(
  runtime: AgentRuntimeInternal,
  traceContext: TraceContext,
  message: string,
  event: string,
  fields: Record<string, unknown>,
): void {
  runtime.logger?.debug(message, {
    ...traceContextToLogContext(traceContext),
    event,
    module: "core.runtime",
    ...fields,
  });
}

/** 切出一条服务端已执行工具轮次，落盘前置文本/思考并开启运行中工具卡片。 */
export async function commitProviderToolCallRound(params: {
  runtime: AgentRuntimeInternal;
  context: Parameters<typeof settleUnfinishedProviderToolCards>[1];
  round: ProviderToolRound;
  rounds: ProviderToolRound[];
  startedAt: Map<string, number>;
  previousStartedAt: number;
  beginNextRound: () => number;
  publishStreamSnapshot: () => void;
}): Promise<void> {
  const {
    runtime,
    context,
    round,
    rounds,
    startedAt,
    previousStartedAt,
    beginNextRound,
    publishStreamSnapshot,
  } = params;
  rounds.push(round);
  await persistProviderToolRoundContent(runtime, context, round, previousStartedAt);
  const nextStartedAt = beginNextRound();
  startedAt.set(round.toolCall.id, nextStartedAt);
  await startProviderToolCard(runtime, context, round.toolCall, nextStartedAt);
  publishStreamSnapshot();
}

/** 匹配并完成对应的服务端内置工具轮次，排空流事件队列后写入结果卡片与持久化记录。 */
export async function completeProviderToolResultRound(params: {
  runtime: AgentRuntimeInternal;
  context: Parameters<typeof settleUnfinishedProviderToolCards>[1];
  rounds: ProviderToolRound[];
  startedAt: ReadonlyMap<string, number>;
  fallbackStartedAt: number;
  toolCallId: string;
  output: unknown;
  isError: boolean;
  drainStreamingEvents: () => Promise<void>;
  publishStreamSnapshot: () => void;
}): Promise<void> {
  const round = params.rounds.find(
    (candidate) => candidate.toolCall.id === params.toolCallId && !candidate.result,
  );
  if (!round) return;
  const result = {
    output: providerToolOutputText(params.output),
    isError: params.isError,
  };
  round.result = result;
  await params.drainStreamingEvents();
  await finishProviderToolCard(
    params.runtime,
    params.context,
    { ...round, result },
    params.startedAt.get(round.toolCall.id) ?? params.fallbackStartedAt,
  );
  params.publishStreamSnapshot();
}
