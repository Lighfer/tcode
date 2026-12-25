import { projectRuntimeModelRequestMedia } from "./model-request-media-projection.js";
import { beginLocalTurnPreparation } from "@tcode/contracts";
import { runWithModelInvocationContext } from "../deps.js";
import { normalizeModelToolCallsForRuntime } from "../helpers/index.js";
import type { RunModelTextRequestOptions, RuntimeModelTextResult } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { modelRequestTokenLimitLogContext } from "./model-token-limits.js";
import {
  recordRequestContextComposition,
  recordRequestContextCompositionUsage,
} from "../context-composition/state.js";
import { createRuntimeModelInvocationContext } from "./model-invocation.js";
import { executeStreamingModelRequest } from "./model-stream-execution.js";

export async function runModelTextRequest(
  this: AgentRuntimeInternal,
  options: RunModelTextRequestOptions,
): Promise<RuntimeModelTextResult> {
  const finishAssembly = beginLocalTurnPreparation(options.traceContext, "request_assembly");
  const model = options.model;
  const executionModelSelection = {
    providerId: model.providerId,
    modelId: model.modelId,
  };
  // 闲时 turn 只覆盖了父 runtime 的默认模型，foreground child 重新建
  // request 时仍读取 session 配置，导致 provider options/capability 与本轮模型分叉。
  // turn 快照存在时必须整体采用快照，不能用 `??` 回退到用户模型的字段。
  const projectedOptions = await projectRuntimeModelRequestMedia(this, options, model);
  // 正常请求传递模型级 effective 预算，Compact 传递 min(effective, 20K) 的 summary
  // 任务预算；adapter 只做 provider 兼容映射，不再施加独立 global cap。
  using statusSink = this.createModelStatusSink(
    projectedOptions.traceContext,
    projectedOptions.events,
    {
      ...(projectedOptions.onModelNetworkStatus
        ? { onStatus: projectedOptions.onModelNetworkStatus }
        : {}),
      ...(projectedOptions.streamRecovery
        ? { streamRecovery: projectedOptions.streamRecovery }
        : {}),
    },
  );
  const baseModelInvocationContext = createRuntimeModelInvocationContext(
    this,
    projectedOptions,
    model,
    statusSink,
  );
  const modelInvocationContext = projectedOptions.anomalyGuardMarkers?.length
    ? {
        ...baseModelInvocationContext,
        anomalyGuardMarkers: projectedOptions.anomalyGuardMarkers,
      }
    : baseModelInvocationContext;
  const requestOptions = projectedOptions as RunModelTextRequestOptions & {
    toolSearchEnabled?: boolean;
  };
  const modelRequest = {
    messages: projectedOptions.messages,
    tools: projectedOptions.tools,
    ...(requestOptions.toolSearchEnabled !== undefined
      ? { toolSearchEnabled: requestOptions.toolSearchEnabled }
      : {}),
    abortSignal: projectedOptions.abortSignal,
    ...(projectedOptions.maxOutputTokens !== undefined
      ? { options: { maxOutputTokens: projectedOptions.maxOutputTokens } }
      : {}),
  };

  this.logger?.debug(
    "Model request token limits",
    modelRequestTokenLimitLogContext({
      contextWindow: model.properties.contextWindow,
      maxOutputTokens: projectedOptions.maxOutputTokens,
      modelContextBudgetStrategy: this.config.modelContextBudgetStrategy,
      traceContext: projectedOptions.traceContext,
    }),
  );
  const contextUsageSnapshot = this.buildContextUsageSnapshot(projectedOptions);
  const contextUsageBreakdown = this.buildContextUsageBreakdownFromSnapshot(contextUsageSnapshot);
  this.logContextUsageSnapshot(projectedOptions, contextUsageSnapshot);
  // context 组成的「请求」相位与圆环来自同一次分解。
  recordRequestContextComposition(this, {
    model,
    breakdown: contextUsageSnapshot.composition,
  });

  if (!this.shouldStreamModelText()) {
    const result = await runWithModelInvocationContext(modelInvocationContext, () =>
      model.generateText(modelRequest),
    );
    const normalizedToolCalls = normalizeModelToolCallsForRuntime(result.toolCalls, {
      logger: this.logger,
      model: executionModelSelection,
      source: "generateText",
      traceContext: projectedOptions.traceContext,
    });
    recordRequestContextCompositionUsage(this, contextUsageSnapshot.composition, result.usage);
    return {
      ...result,
      ...(contextUsageBreakdown.length > 0 ? { contextUsageBreakdown } : {}),
      toolCalls: normalizedToolCalls,
    };
  }

  return await executeStreamingModelRequest(this, {
    contextUsageBreakdown,
    contextUsageSnapshot,
    executionModelSelection,
    finishAssembly,
    model,
    modelInvocationContext,
    modelRequest,
    options: projectedOptions,
  });
}
