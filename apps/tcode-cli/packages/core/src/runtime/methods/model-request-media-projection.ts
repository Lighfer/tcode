import type { AgentRuntimeInternal } from "../internal.js";
import type { RunModelTextRequestOptions } from "../types.js";
import type { Model } from "@tcode/contracts";
import {
  logModelRequestMediaSummary,
  logMediaBudgetProjection,
  logMediaCapabilityProjection,
  projectMessagesWithMediaAttachmentPaths,
  projectMessagesForModelMediaPolicy,
} from "../helpers/index.js";

/** 使用本次绑定模型投影媒体能力与预算，保持实际请求及诊断为同一份结果。 */
export async function projectRuntimeModelRequestMedia(
  runtime: AgentRuntimeInternal,
  options: RunModelTextRequestOptions,
  model: Model,
): Promise<RunModelTextRequestOptions> {
  const mediaPathMessages = await projectMessagesWithMediaAttachmentPaths(
    options.messages,
    runtime.artifactStore,
  );
  // 真实会话曾单独拼装媒体策略而遗漏图片数量；与辅助调用复用同一最终请求策略。
  const { capabilityProjection, mediaBudgetProjection: mediaProjection } =
    projectMessagesForModelMediaPolicy(mediaPathMessages, model.properties.inputFormat, {
      latestRealUserMessageIndex: options.latestRealUserMessageIndex,
    });
  logMediaCapabilityProjection(runtime.logger, options.traceContext, capabilityProjection, {
    event: "model.request.media_capability_projection",
    message: "Model request media capability projection",
    model: `${model.providerId}/${model.modelId}`,
  });
  logMediaBudgetProjection(runtime.logger, options.traceContext, mediaProjection, {
    event: "model.request.media_projection",
    message: "Model request media budget projection",
  });
  const projectedOptions =
    mediaProjection.messages === options.messages
      ? options
      : { ...options, messages: mediaProjection.messages };
  logModelRequestMediaSummary(runtime.logger, projectedOptions.traceContext, {
    incomingMessages: options.messages,
    mediaProjection,
    providerMessages: projectedOptions.messages,
  });
  return projectedOptions;
}
