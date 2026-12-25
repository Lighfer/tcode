import { committedToolSearchDelivery } from "./turn-output-token-continuation.js";
import { createPartId } from "../deps.js";
import type { MessageId, TraceContext } from "../deps.js";
import { toTokenUsageInfo } from "../helpers/index.js";
import type { AgentRuntimeInternal } from "../internal.js";
import type { RuntimeModelTextResult } from "../types.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";

export function maxResultBlockIndex(result: RuntimeModelTextResult): number {
  const indices = [
    ...(result.reasoning ?? []),
    ...(result.textBlocks ?? []),
    ...(result.toolCalls ?? []),
    ...(result.providerToolRounds ?? []).flatMap((round) => [
      ...round.reasoning,
      ...(round.textBlocks ?? []),
      round.toolCall,
    ]),
  ].map((block) => block.blockIndex ?? -1);
  return Math.max(-1, ...indices);
}

export function buildAutomationCreateLimitFallback(input: string): string {
  if (/\p{Script=Han}/u.test(input)) {
    return "定时任务已达到 20 个上限，本次未创建。请前往“自动化”手动删除一个已有任务后重试。";
  }
  return "The limit of 20 scheduled tasks has been reached, so no task was created. Manually delete an existing task on the Automations page, then try again.";
}

export async function persistToolModelStepFinish(
  runtime: AgentRuntimeInternal,
  state: RegularTurnLoopState,
  options: {
    assistantCreatedAt: number;
    assistantMessageId: MessageId;
    modelTraceContext: TraceContext;
    result: RuntimeModelTextResult;
  },
): Promise<void> {
  const model = state.model;
  if (!model) {
    throw new Error("Model-backed turn step finish requires the loop Model");
  }
  await runtime.persistPart(
    {
      id: createPartId(),
      sessionID: runtime.sessionId,
      messageID: options.assistantMessageId,
      type: "step-finish",
      reason: options.result.finishReason,
      cost: 0,
      tokens: toTokenUsageInfo(options.result.usage),
    },
    options.modelTraceContext,
  );
  await runtime.persistAssistantMessage(
    options.assistantMessageId,
    state.currentUserMessageId,
    options.assistantCreatedAt,
    {
      toolSearchDelivery: committedToolSearchDelivery(state.turnRequestState),
      completed: Date.now(),
      finish: options.result.finishReason,
      tokens: toTokenUsageInfo(options.result.usage),
      signedReasoningReset: options.result.signedReasoningReset,
    },
    options.modelTraceContext,
    model,
  );
}
