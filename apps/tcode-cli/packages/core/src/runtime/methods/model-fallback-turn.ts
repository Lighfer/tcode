import type { ModelFallbackRef } from "@tcode/shared";
import type { MessageId, Model, ModelSelection, TraceContext } from "../deps.js";
import { TurnMachineImpl } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { createTurnModel, persistRuntimeModelSelection } from "./turn-model.js";
import { recordModelHistoryRound, type RegularTurnLoopState } from "./turn-loop-state.js";
import {
  appendFallbackFailureNote,
  formatFallbackFailureNote,
  modelFallbackKey,
  planFallbackSelection,
  readModelFailoverReason,
  selectNextModelFallback,
  type FallbackFailure,
} from "./model-fallback.js";

/**
 * 同一模型的重试预算已经在 adapter 用完。这里只在可换失败上把本回合切到下一个备用模型。
 * 这次 model step 还没提交工具结果，所以丢弃占位 assistant，已有工具结果留在 turn history。
 */
export async function continueTurnAfterModelFallback(
  runtime: AgentRuntimeInternal,
  input: {
    abandonStreaming: () => Promise<void> | void;
    assistantCreatedAt: number;
    assistantMessageId: MessageId;
    error: unknown;
    modelTraceContext: TraceContext;
    state: RegularTurnLoopState;
  },
): Promise<boolean> {
  if (input.state.turnAbortSignal.aborted) return false;
  if (!readModelFailoverReason(input.error)) return false;

  const current = {
    providerId: String(input.state.model.providerId),
    modelId: String(input.state.model.modelId),
  };
  const tried = input.state.modelFallbackTried ?? [];
  const activation = activateNextFallbackModel(runtime, {
    current,
    tried,
    primaryReasoningLevel: input.state.model.options.reasoningLevel,
  });
  if (!activation.activated) {
    // 链里的候选都无法启用时仍以原错误失败；原因写进错误消息，
    // 否则用户只看到主模型的失败，不知道备用模型为什么没有接手。
    if (activation.failures.length > 0) {
      appendFallbackFailureNote(input.error, formatFallbackFailureNote(activation.failures));
    }
    return false;
  }
  const { next, selection, model } = activation;

  await input.abandonStreaming();
  await runtime.persistAssistantMessage(
    input.assistantMessageId,
    input.state.userMessageId,
    input.assistantCreatedAt,
    {
      completed: Date.now(),
      finish: "model_fallback_discarded",
    },
    input.modelTraceContext,
    input.state.model,
  );
  input.state.modelResponse = "";
  input.state.modelStepCount += 1;
  recordModelHistoryRound(input.state);
  input.state.turnMachine = new TurnMachineImpl(input.state.turnMachine.receiveModelResponse(""));
  input.state.turnMachine = new TurnMachineImpl(input.state.turnMachine.aggregateResults());
  input.state.model = model;
  input.state.modelFallbackTried = dedupeTried([...tried, current, next]);

  if (input.state.modelSelectionScope === "execution") {
    runtime.logger?.info("Model fallback applied inside an execution-scoped turn", {
      event: "model.fallback.applied",
      modelId: next.modelId,
      module: "core.runtime",
      providerId: next.providerId,
      reasoningLevel: model.options.reasoningLevel,
      scope: "execution",
      status: "completed",
    });
    return true;
  }

  const previousSelection = runtime.getSessionModelSelection();
  runtime.setSessionModelSelection(selection);
  await persistRuntimeModelSelection(runtime, selection);
  await runtime.emitModelSelected({
    model,
    modelSelection: selection,
    effectiveReasoningLevel: model.options.reasoningLevel,
    origin: "turnFallback",
    previousModelSelection: previousSelection,
    supportedThoughtLevels: model.optionSpecs.reasoningLevel.values,
    traceContext: input.modelTraceContext,
  });
  runtime.logger?.info("Model fallback applied for the rest of the turn", {
    event: "model.fallback.applied",
    fromModelId: current.modelId,
    fromProviderId: current.providerId,
    modelId: next.modelId,
    module: "core.runtime",
    providerId: next.providerId,
    reasoningLevel: model.options.reasoningLevel,
    status: "completed",
  });
  return true;
}

type FallbackActivation =
  | { activated: true; next: ModelFallbackRef; selection: ModelSelection; model: Model }
  | { activated: false; failures: FallbackFailure[] };

/**
 * 按备用链顺序启用第一个可用的备用模型。
 * 无法启用的候选（目录里查不到、被禁用或创建失败）记入 failures 并写 warn 日志，继续取链里的下一个；
 * 每轮都会把失败的候选加入跳过集合，备用链最多 3 个，循环必然结束。
 */
function activateNextFallbackModel(
  runtime: AgentRuntimeInternal,
  input: {
    current: ModelFallbackRef;
    tried: readonly ModelFallbackRef[];
    primaryReasoningLevel: string | undefined;
  },
): FallbackActivation {
  const chain = runtime.config.modelFallbackChain ?? [];
  const catalog = runtime.modelCatalogPort?.listModels();
  const skipped: ModelFallbackRef[] = [];
  const failures: FallbackFailure[] = [];

  let next = selectNextModelFallback({ current: input.current, chain, tried: input.tried });
  while (next) {
    const plan = planFallbackSelection({
      target: next,
      primaryReasoningLevel: input.primaryReasoningLevel,
      catalog,
    });

    let failureReason = plan.unavailableReason;
    if (failureReason === undefined) {
      try {
        const model = createTurnModel(runtime, { selection: plan.selection });
        return { activated: true, next, selection: plan.selection, model };
      } catch (cause) {
        failureReason = cause instanceof Error ? cause.message : String(cause);
      }
    }

    runtime.logger?.warn("Model fallback skipped because the backup model could not be enabled", {
      event: "model.fallback.create_failed",
      modelId: next.modelId,
      module: "core.runtime",
      primaryReasoningLevel: input.primaryReasoningLevel,
      providerId: next.providerId,
      reason: failureReason,
      reasoningLevel: plan.reasoningLevel,
      status: "failed",
    });
    skipped.push(next);
    failures.push({ providerId: next.providerId, modelId: next.modelId, reason: failureReason });
    next = selectNextModelFallback({
      current: input.current,
      chain,
      tried: [...input.tried, ...skipped],
    });
  }

  return { activated: false, failures };
}

function dedupeTried(refs: readonly { providerId: string; modelId: string }[] | undefined) {
  const seen = new Set<string>();
  const next: { providerId: string; modelId: string }[] = [];
  for (const ref of refs ?? []) {
    const key = modelFallbackKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(ref);
  }
  return next;
}
