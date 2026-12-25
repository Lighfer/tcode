import { runWithModelInvocationContext } from "../deps.js";
import type {
  ModelReasoningContentBlock,
  ModelTextContentBlock,
  ModelToolCall,
  ModelUsage,
  ToolCallId,
} from "../deps.js";
import { normalizeStreamError, normalizeModelToolCallsForRuntime } from "../helpers/index.js";
import type { RunModelTextRequestOptions, RuntimeModelTextResult } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { createModelStreamDeltaDispatcher, logModelStreamToolEvent } from "./model-stream-delta.js";
import {
  createTextBlock,
  getOrCreateReasoningBlock,
  getOrCreateTextBlock,
} from "./reasoning-stream.js";
import { recordRequestContextCompositionUsage } from "../context-composition/state.js";
import type { createRuntimeModelInvocationContext } from "./model-invocation.js";
import { finalizeRuntimeModelStream } from "./model-stream-finalization.js";
import { type ProviderToolRound } from "../provider-tool-rounds/contract.js";
import {
  commitProviderToolCallRound,
  completeProviderToolResultRound,
  settleProviderToolCardsSafely,
} from "./model-stream-delta.js";

/** 执行流式模型请求、聚合块索引与服务端工具轮次并提交流结束收口。 */
export async function executeStreamingModelRequest(
  runtime: AgentRuntimeInternal,
  input: {
    contextUsageBreakdown: ReturnType<
      AgentRuntimeInternal["buildContextUsageBreakdownFromSnapshot"]
    >;
    contextUsageSnapshot: ReturnType<AgentRuntimeInternal["buildContextUsageSnapshot"]>;
    executionModelSelection: {
      providerId: RunModelTextRequestOptions["model"]["providerId"];
      modelId: RunModelTextRequestOptions["model"]["modelId"];
    };
    finishAssembly: () => void;
    model: RunModelTextRequestOptions["model"];
    modelInvocationContext: ReturnType<typeof createRuntimeModelInvocationContext>;
    modelRequest: Parameters<RunModelTextRequestOptions["model"]["streamText"]>[0];
    options: RunModelTextRequestOptions;
  },
): Promise<RuntimeModelTextResult> {
  const {
    contextUsageBreakdown,
    contextUsageSnapshot,
    executionModelSelection,
    finishAssembly,
    model,
    modelInvocationContext,
    modelRequest,
    options,
  } = input;

  // blockIndex 是一次响应里所有块（reasoning、text、tool）共用的到达序号，服务端工具分轮时不重置。
  // 不用 provider 事件里的 id：tool_use 事件的 id 是调用 id，不是块位置。
  let nextBlockIndex = 0;
  const allocateBlockIndex = () => nextBlockIndex++;
  const lastAllocatedBlockIndex = () => (nextBlockIndex > 0 ? nextBlockIndex - 1 : undefined);
  const toolBlockIndexById = new Map<string, number>();
  // text/reasoning 只属于当前轮；每遇到服务端内置工具就收进 providerToolRounds 并重新开始。
  let text = "";
  let textBlocks: ModelTextContentBlock[] = [];
  const textById = new Map<string, ModelTextContentBlock>();
  // 本次响应里已有文字块时，新块才可能被 live 界面接到上一行；只有这时才补发 text_start。
  let hasTextBlockInResponse = false;
  let finishReason = "unknown";
  let usage: ModelUsage = {};
  let providerMetadata: Record<string, unknown> | undefined;
  let signedReasoningReset = false;
  let reasoning: ModelReasoningContentBlock[] = [];
  const reasoningById = new Map<string, ModelReasoningContentBlock>();
  const toolCalls: ModelToolCall[] = [];
  const toolCallIds = new Set<string>();
  const providerToolRounds: ProviderToolRound[] = [];
  const providerToolStartedAt = new Map<string, number>();
  let roundStartedAt = Date.now();
  const providerToolCardContext = {
    assistantMessageId: options.assistantMessageId,
    events: options.events,
    traceContext: options.traceContext,
  };
  const publishStreamSnapshot = () =>
    options.onStreamSnapshot?.({
      reasoning,
      text,
      textBlocks,
      ...(providerToolRounds.length > 0 ? { providerToolRounds } : {}),
    });
  const {
    appendToolInputDelta,
    clearToolInputBuffer,
    drain: drainStreamingEvents,
    enqueue: enqueueStreamingEvent,
    enqueueAndDrain: enqueueStreamingEventAndDrain,
    enqueueKind,
    flushAllToolInputDeltas,
    flushToolInputDelta,
  } = createModelStreamDeltaDispatcher(runtime, options);

  const modelStream = runWithModelInvocationContext(modelInvocationContext, () =>
    model.streamText(modelRequest),
  );
  finishAssembly();
  try {
    for await (const event of modelStream) {
      switch (event.type) {
        case "start": {
          await enqueueKind("start");
          break;
        }

        case "text_start": {
          createTextBlock({ id: event.id, textBlocks, textById, allocateBlockIndex });
          hasTextBlockInResponse = true;
          await enqueueKind("text_start");
          break;
        }

        case "text_delta": {
          const { block, created } = getOrCreateTextBlock({
            id: event.id,
            textBlocks,
            textById,
            allocateBlockIndex,
            lastAllocatedBlockIndex,
          });
          block.text += event.text;
          if (created && hasTextBlockInResponse) {
            // 这个块没有 text_start（例如工具之后复用了旧 id），上一段文字的行可能还开着。
            // 补发一次，live 才会和冷恢复一样每个文字块一行。
            await enqueueKind("text_start");
          }
          hasTextBlockInResponse = true;
          text += event.text;
          options.onStreamTextDelta?.(event.text);
          publishStreamSnapshot();
          await enqueueKind("text_delta", event.text);
          break;
        }

        case "text_end": {
          await enqueueKind("text_end");
          break;
        }

        case "reasoning_start": {
          const block = getOrCreateReasoningBlock({
            id: event.id,
            providerMetadata: event.providerMetadata,
            reasoning,
            reasoningById,
            allocateBlockIndex,
          });
          if (event.providerMetadata) {
            block.providerOptions = event.providerMetadata;
          }
          await enqueueKind("reasoning_start");
          break;
        }

        case "reasoning_delta": {
          const block = getOrCreateReasoningBlock({
            id: event.id,
            providerMetadata: event.providerMetadata,
            reasoning,
            reasoningById,
            allocateBlockIndex,
          });
          block.text += event.text;
          options.onStreamReasoningDelta?.(event.text);
          if (event.providerMetadata) block.providerOptions = event.providerMetadata;
          publishStreamSnapshot();
          await enqueueKind("reasoning_delta", event.text);
          break;
        }

        case "reasoning_end": {
          const block = reasoningById.get(event.id);
          if (block && event.providerMetadata) {
            block.providerOptions = event.providerMetadata;
          }
          reasoningById.delete(event.id);
          await enqueueKind("reasoning_end");
          break;
        }

        case "tool_input_start": {
          const toolCallId = event.id as ToolCallId;
          clearToolInputBuffer(toolCallId);
          if (!toolBlockIndexById.has(event.id)) {
            toolBlockIndexById.set(event.id, allocateBlockIndex());
          }
          logModelStreamToolEvent(
            runtime,
            options.traceContext,
            "Model streaming tool input started",
            "model.streaming.tool_input_start",
            {
              providerExecuted: event.providerExecuted,
              toolCallId,
              toolName: event.toolName,
            },
          );
          await enqueueStreamingEvent({
            assistantMessageId: options.assistantMessageId,
            delta: "",
            done: false,
            kind: "tool_input_start",
            providerExecuted: event.providerExecuted,
            toolCallId,
            toolName: event.toolName,
          });
          break;
        }

        case "tool_input_delta": {
          // 先检测再入缓冲：重复检测抛错时，触发错误的增量及其后续事件都不能进入流队列。
          options.onStreamToolInputDelta?.(event.id, event.delta);
          await appendToolInputDelta(event.id as ToolCallId, event.delta);
          break;
        }

        case "tool_input_end": {
          await flushToolInputDelta(event.id as ToolCallId);
          logModelStreamToolEvent(
            runtime,
            options.traceContext,
            "Model streaming tool input ended",
            "model.streaming.tool_input_end",
            {
              toolCallId: event.id,
            },
          );
          await enqueueStreamingEvent({
            assistantMessageId: options.assistantMessageId,
            delta: "",
            done: false,
            kind: "tool_input_end",
            toolCallId: event.id as ToolCallId,
          });
          break;
        }

        case "tool_call": {
          const [toolCall] =
            normalizeModelToolCallsForRuntime([event.toolCall], {
              logger: runtime.logger,
              model: executionModelSelection,
              source: "streamText",
              traceContext: options.traceContext,
            }) ?? [];
          if (!toolCall) {
            break;
          }
          await flushToolInputDelta(toolCall.id as ToolCallId);
          if (toolCallIds.has(toolCall.id)) {
            // 防御原因：协议兼容或自定义 adapter 路径可能重复投递同 id 的 final tool_call；
            // runtime 按 id 去重，避免同一次响应内重复执行。
            break;
          }
          toolCallIds.add(toolCall.id);
          // 没有 tool_input_start 的调用（例如 mcp_tool_use）在这里分配。
          // 必须早于 push、onStreamToolCall 和分轮：它们都会把这个对象继续往下传。
          toolCall.blockIndex = toolBlockIndexById.get(toolCall.id) ?? allocateBlockIndex();
          toolCalls.push(toolCall);
          logModelStreamToolEvent(
            runtime,
            options.traceContext,
            "Model streaming tool call completed",
            "model.streaming.tool_call",
            {
              inputKeys:
                typeof toolCall.input === "object" &&
                toolCall.input !== null &&
                !Array.isArray(toolCall.input)
                  ? Object.keys(toolCall.input as Record<string, unknown>)
                  : [],
              toolCallId: toolCall.id,
              toolName: toolCall.name,
            },
          );
          await enqueueStreamingEventAndDrain({
            assistantMessageId: options.assistantMessageId,
            delta: "",
            done: false,
            input: toolCall.input,
            kind: "tool_call",
            toolCallId: toolCall.id as ToolCallId,
            toolName: toolCall.name,
          });
          options.onStreamToolCall?.(toolCall);
          if (toolCall.providerExecuted) {
            // 服务端已执行：收起当前轮并按流顺序落盘，卡片先显示为运行中，等结果事件补齐。
            // messageId 是这一轮 part 落盘的消息，也是 compact 分组键（与冷恢复的 message.info.id 相同）。
            await commitProviderToolCallRound({
              runtime,
              context: providerToolCardContext,
              round: {
                messageId: options.assistantMessageId,
                reasoning,
                text,
                textBlocks,
                toolCall,
              },
              rounds: providerToolRounds,
              startedAt: providerToolStartedAt,
              previousStartedAt: roundStartedAt,
              beginNextRound: () => {
                text = "";
                textBlocks = [];
                textById.clear();
                reasoning = [];
                reasoningById.clear();
                roundStartedAt = Date.now();
                return roundStartedAt;
              },
              publishStreamSnapshot,
            });
          }
          break;
        }

        case "provider_tool_result": {
          await completeProviderToolResultRound({
            runtime,
            context: providerToolCardContext,
            rounds: providerToolRounds,
            startedAt: providerToolStartedAt,
            fallbackStartedAt: roundStartedAt,
            toolCallId: event.toolCallId,
            output: event.output,
            isError: event.isError,
            drainStreamingEvents,
            publishStreamSnapshot,
          });
          break;
        }

        case "finish": {
          finishReason = event.finishReason;
          usage = event.usage;
          providerMetadata = event.providerMetadata;
          signedReasoningReset = event.signedReasoningReset === true;
          await flushAllToolInputDeltas();
          await enqueueStreamingEventAndDrain({
            assistantMessageId: options.assistantMessageId,
            delta: "",
            done: true,
            kind: "finish",
          });
          break;
        }

        case "error": {
          await flushAllToolInputDeltas();
          await enqueueStreamingEventAndDrain({
            assistantMessageId: options.assistantMessageId,
            delta: "",
            done: true,
            kind: "error",
          });
          // AI SDK 的 error chunk 常是 ProviderBusinessError 的 plain object（如 3007），
          // 若只做 JSON.stringify 会丢失 providerCode，UI 只能看到泛化的 stream 失败文案。
          throw normalizeStreamError(event.error);
        }
      }
    }
  } catch (error) {
    await drainStreamingEvents();
    // 失败或取消发生在服务端调用与结果之间时，卡片也要有终态；收口失败不能盖住原始错误。
    await settleProviderToolCardsSafely(
      runtime,
      providerToolCardContext,
      providerToolRounds,
      providerToolStartedAt,
      options.traceContext,
      publishStreamSnapshot,
      true,
    );
    throw error;
  }
  await drainStreamingEvents();
  await settleProviderToolCardsSafely(
    runtime,
    providerToolCardContext,
    providerToolRounds,
    providerToolStartedAt,
    options.traceContext,
    publishStreamSnapshot,
  );

  recordRequestContextCompositionUsage(runtime, contextUsageSnapshot.composition, usage);
  return finalizeRuntimeModelStream.call(runtime, options, executionModelSelection, {
    ...(contextUsageBreakdown.length > 0 ? { contextUsageBreakdown } : {}),
    finishReason,
    providerMetadata,
    reasoning: reasoning.length > 0 ? reasoning : undefined,
    text,
    textBlocks,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    ...(providerToolRounds.length > 0 ? { providerToolRounds } : {}),
    usage,
    ...(signedReasoningReset ? { signedReasoningReset } : {}),
  });
}
