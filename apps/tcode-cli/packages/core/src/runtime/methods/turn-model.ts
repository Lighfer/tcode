import {
  acceptSubmissionModelSelection,
  recordPublishedModelSelection,
} from "./submission-model-selection.js";
export {
  acceptSubmissionModelSelection,
  recordPublishedModelSelection,
} from "./submission-model-selection.js";
import {
  type Model,
  type ModelSelection,
  type TraceContext,
  type TurnInputIntentMetadata,
} from "@tcode/contracts";
import { getCurrentModelInvocationContext } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { cloneModelSelection } from "../model-selection.js";
import { createRefreshRuntimeHeadersBeforeModelAttempt } from "./model-runtime-headers.js";
import { createRuntimeModel, withModelInvocationContext } from "./runtime-model.js";
import { applySubmissionPermissionMode } from "../submission-permission-mode.js";

export function createTurnModel(
  runtime: AgentRuntimeInternal,
  options: {
    selection?: ModelSelection;
    requestDependencies?: import("@tcode/contracts").ModelRequestDependencies;
  } = {},
): Model {
  const selection = options.selection ?? runtime.getSessionModelSelection();
  const model = createRuntimeModel(runtime, {
    selection,
    requestDependencies: options.requestDependencies,
  });
  return withModelInvocationContext(model, (request) => ({
    refreshRuntimeHeadersBeforeAttempt: createRefreshRuntimeHeadersBeforeModelAttempt(runtime, {
      abortSignal: request.abortSignal,
      model,
      traceContext: getCurrentModelInvocationContext()?.traceContext ?? runtime.rootTraceContext,
    }),
  }));
}

/**
 * 在 Submission 真正开始执行或 Guide 被下一次 model step 消费时应用其执行配置。
 * 选择只决定新创建的 Model；已经被其他 Loop 持有的 Model 不会被修改。
 */
export async function applySubmissionExecutionState(
  runtime: AgentRuntimeInternal,
  intent: TurnInputIntentMetadata | undefined,
  traceContext: TraceContext,
  modelExecution?: import("../types.js").ModelExecutionContext,
  preparedModel?: Model,
): Promise<Model | undefined> {
  const selection = intent?.modelSelection;
  let model = preparedModel;

  if (selection) {
    // preparedModel 来自 turn 入口的 admitted 快照；若与本次 intent Selection 不一致
    // （例如入口曾回退到 Session 旧选型），不能用 ??= 继续沿用旧 Model 句柄。
    const preparedMatchesSelection =
      model !== undefined &&
      model.providerId === selection.providerId &&
      model.modelId === selection.modelId &&
      // 入口已用本次 Selection 创建模型；未指定推理级别时，模型解析出的默认值不代表选型变化。
      (selection.options?.reasoningLevel === undefined ||
        model.options?.reasoningLevel === selection.options.reasoningLevel);
    const nextModel =
      preparedMatchesSelection && model
        ? model
        : createTurnModel(runtime, {
            selection,
            requestDependencies: modelExecution?.requestDependencies,
          });
    model = nextModel;
    if (modelExecution?.selectionScope !== "execution") {
      await acceptSubmissionModelSelection(runtime, intent, traceContext, modelExecution);
      const appliedSelection = cloneModelSelection(selection);
      const previousSelection = recordPublishedModelSelection(runtime, selection);
      if (!sameModelSelection(previousSelection, appliedSelection)) {
        await runtime.emitModelSelected({
          model: nextModel,
          modelSelection: appliedSelection,
          effectiveReasoningLevel: nextModel.options.reasoningLevel,
          previousModelSelection: previousSelection,
          supportedThoughtLevels: nextModel.optionSpecs.reasoningLevel.values,
          traceContext,
        });
      }
    }
  }

  if (intent?.mode !== undefined || intent?.planEnabled !== undefined) {
    await applySubmissionPermissionMode(runtime, intent, traceContext);
  }

  return model;
}

export function sameModelSelection(
  left: ModelSelection | undefined,
  right: ModelSelection,
): boolean {
  return (
    left?.providerId === right.providerId &&
    left.modelId === right.modelId &&
    left.options?.reasoningLevel === right.options?.reasoningLevel
  );
}

export { persistRuntimeModelSelection } from "./runtime-model-selection-persistence.js";
