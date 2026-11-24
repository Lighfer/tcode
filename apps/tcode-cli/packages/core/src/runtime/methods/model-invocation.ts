import type { Model, ModelInvocationContext, ModelStatusSink } from "@tcode/contracts";
import { traceContextToLogContext } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import type { RunModelTextRequestOptions } from "../types.js";
import { createRefreshRuntimeHeadersBeforeModelAttempt } from "./model-runtime-headers.js";
/** 从同一绑定模型与请求 trace 生成调用上下文，不重新选择模型或另建会话事实。 */
export function createRuntimeModelInvocationContext(
  runtime: AgentRuntimeInternal,
  projectedOptions: RunModelTextRequestOptions,
  model: Model,
  statusSink?: ModelStatusSink,
): ModelInvocationContext {
  return {
    metadata: traceContextToLogContext(projectedOptions.traceContext),
    // 会话类型、重试预算与准入端口由 createRuntimeModel 绑在句柄上
    // turn step 与工具内部的模型调用同一来源。
    modelCall: {
      // 普通 Agent Step 以前只靠 metadata.querySource 在 Adapter 中反推
      // operation/actor；元数据一旦改名或缺失，就会误记为 tool_internal_model_call。
      // Runtime 已经拥有原始执行语义，应在请求边界直接声明，旧映射只作兼容兜底。
      actorKind: runtime.agentTelemetry.actorKind,
      operation: "agent_step" as const,
      operationId: projectedOptions.traceContext.spanId,
      ...(projectedOptions.streamRecovery
        ? {
            callCause: "recovery" as const,
            attributes: {
              streamRecoveryNumber: projectedOptions.streamRecovery.retryNumber,
            },
          }
        : {}),
    },
    statusSink:
      statusSink ??
      runtime.createModelStatusSink(projectedOptions.traceContext, projectedOptions.events, {
        ...(projectedOptions.onModelNetworkStatus
          ? { onStatus: projectedOptions.onModelNetworkStatus }
          : {}),
        ...(projectedOptions.streamRecovery
          ? { streamRecovery: projectedOptions.streamRecovery }
          : {}),
      }),
    traceContext: projectedOptions.traceContext,
    refreshRuntimeHeadersBeforeAttempt: createRefreshRuntimeHeadersBeforeModelAttempt(runtime, {
      abortSignal: projectedOptions.abortSignal,
      model,
      traceContext: projectedOptions.traceContext,
    }),
    // SSE 已经输出后由 core recovery 重发新请求；这些请求在 adapter 看起来都是 attempt=1，
    // 必须把 recovery 次数带过去，才能把 idle timeout 从首请求窗口逐次递增。
    streamIdleTimeoutRetryNumber: projectedOptions.streamRecovery?.retryNumber,
    streamRecovery: projectedOptions.streamRecovery,
  };
}
