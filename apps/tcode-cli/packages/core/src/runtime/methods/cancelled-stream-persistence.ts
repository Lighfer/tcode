import { createPartId } from "../deps.js";
import type { MessageId, TraceContext } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import type { RuntimeModelStreamSnapshot } from "../types.js";
import { persistTextBlockParts } from "./message-persistence.js";
import { buildAssistantEntries, createRuntimeAssistantEntry } from "../../agent/message-history.js";
import {
  createProviderToolRoundEntries,
  orderedAssistantHistoryBlocks,
  providerToolRoundsCompactGroupKey,
  withCompactGroupKey,
} from "../provider-tool-rounds/contract.js";
import { recordModelHistoryRound, type RegularTurnLoopState } from "./turn-loop-state.js";
import {
  commitTurnRequestEntries,
  hasAssistantReasoningContent,
} from "./turn-output-token-continuation.js";

export async function persistCancelledStreamSnapshot(
  runtime: AgentRuntimeInternal,
  options: {
    assistantCreatedAt: number;
    assistantMessageId: MessageId;
    snapshot: RuntimeModelStreamSnapshot;
    traceContext: TraceContext;
  },
): Promise<void> {
  // 用户 stop 时模型请求会以异常退出，成功路径里的最终 text/reasoning
  // 持久化不会执行；这里只 flush 已经到达本进程的 text/reasoning，工具仍等终态路径处理。
  const completedAt = Date.now();
  for (const reasoning of options.snapshot.reasoning) {
    if (!hasAssistantReasoningContent(reasoning)) continue;
    await runtime.persistPart(
      {
        id: createPartId(),
        sessionID: runtime.sessionId,
        messageID: options.assistantMessageId,
        type: "reasoning",
        text: reasoning.text,
        ...(reasoning.blockIndex !== undefined ? { blockIndex: reasoning.blockIndex } : {}),
        metadata: reasoning.providerOptions,
        time: {
          start: options.assistantCreatedAt,
          end: completedAt,
        },
      },
      options.traceContext,
    );
  }
  await persistTextBlockParts(
    runtime,
    {
      messageId: options.assistantMessageId,
      textBlocks: options.snapshot.textBlocks,
      text: options.snapshot.text,
      time: { start: options.assistantCreatedAt, end: completedAt },
    },
    options.traceContext,
  );
}

/** 取消流结束后，落盘已收到的块并将实时历史对齐冷恢复语义。 */
export async function handleCancelledStreamTurnStep(
  runtime: AgentRuntimeInternal,
  state: RegularTurnLoopState,
  options: {
    assistantCreatedAt: number;
    assistantMessageId: MessageId;
    snapshot: RuntimeModelStreamSnapshot;
    traceContext: TraceContext;
  },
): Promise<void> {
  await persistCancelledStreamSnapshot(runtime, options);
  const reasoning = options.snapshot.reasoning.filter(hasAssistantReasoningContent);
  const modelRef = state.model
    ? { providerId: state.model.providerId, modelId: state.model.modelId }
    : undefined;
  const orderedBlocks = orderedAssistantHistoryBlocks(options.snapshot);
  if (orderedBlocks) {
    const entries = buildAssistantEntries({
      blocks: orderedBlocks,
      model: modelRef,
      groupKey: providerToolRoundsCompactGroupKey(options.snapshot.providerToolRounds),
    });
    commitTurnRequestEntries(runtime, state.turnRequestState, entries);
    if (entries.length > 0) recordModelHistoryRound(state);
    return;
  }
  const providerRoundEntries = createProviderToolRoundEntries(
    options.snapshot.providerToolRounds,
    modelRef,
    hasAssistantReasoningContent,
  );
  const hasCurrentRound = options.snapshot.text.length > 0 || reasoning.length > 0;
  if (hasCurrentRound || providerRoundEntries.length > 0) {
    commitTurnRequestEntries(
      runtime,
      state.turnRequestState,
      withCompactGroupKey(
        [
          ...providerRoundEntries,
          ...(hasCurrentRound
            ? [createRuntimeAssistantEntry(options.snapshot.text, undefined, reasoning, modelRef)]
            : []),
        ],
        providerToolRoundsCompactGroupKey(options.snapshot.providerToolRounds),
      ),
    );
    recordModelHistoryRound(state);
  }
}
