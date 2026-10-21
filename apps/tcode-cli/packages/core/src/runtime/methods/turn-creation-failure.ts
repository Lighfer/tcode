import type { TraceContext, SessionEvent } from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import type { ExecuteTurnOptions } from "../types.js";
import { traceContextToLogContext } from "../deps.js";
import {
  createTurnFailureError,
  isTurnCancellationError,
  appendTurnOutcomeEvent,
} from "../helpers/index.js";
/** 无普通用户消息的命令及准入图片限制错误沿原错误终态结束，不复制输入写入。 */
export async function recordModelCreationFailure(
  runtime: AgentRuntimeInternal,
  input: {
    error: unknown;
    signal: AbortSignal;
    events: SessionEvent[];
    startedAt: number;
    inputId?: ExecuteTurnOptions["inputId"];
    traceContext: TraceContext;
  },
) {
  const coreError = createTurnFailureError(input.error, input.signal, "模型创建失败");
  await appendTurnOutcomeEvent(runtime, {
    coreError,
    events: input.events,
    durationMs: Date.now() - input.startedAt,
    turnPhase: "model_creation",
    inputId: input.inputId,
    traceContext: input.traceContext,
    fallbackMessage: "模型创建失败",
    logEvent: "turn.failed",
    logLabel: "Turn",
  });
  return coreError;
}
/** 普通创建失败轮只借主链保存输入；取消优先，二次存储失败不能覆盖最早模型原因。 */
export function resolveTurnExecutionFailure(
  runtime: AgentRuntimeInternal,
  input: {
    error: unknown;
    creationFailure?: { error: unknown };
    signal: AbortSignal;
    traceContext: TraceContext;
  },
) {
  const reported =
    input.creationFailure && !isTurnCancellationError(input.error, input.signal)
      ? input.creationFailure.error
      : input.error;
  if (input.creationFailure && reported !== input.error)
    runtime.logger?.warn("模型创建失败后的输入持久化失败", {
      ...traceContextToLogContext(input.traceContext),
      event: "turn.model_creation.input_persistence_failed",
      errorMessage: input.error instanceof Error ? input.error.message : String(input.error),
    });
  return createTurnFailureError(
    reported,
    input.signal,
    input.creationFailure ? "模型创建失败" : "Turn execution failed",
  );
}
