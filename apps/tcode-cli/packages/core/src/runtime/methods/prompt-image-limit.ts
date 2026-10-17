import { countImageAttachments, getModelImageLimitIssue } from "@tcode/shared/model-image-limit";
import { CoreErrorType, createCoreError } from "../deps.js";
import type { Model, ModelSelection, TurnState } from "../deps.js";
import type { ModelRequestDependencies } from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import { createRuntimeModel } from "./runtime-model.js";

export function assertModelPromptImageLimit(
  model: Model | undefined,
  attachments: TurnState["attachments"],
): void {
  const issue = getModelImageLimitIssue(
    model?.properties.inputFormat,
    countImageAttachments(attachments),
  );
  if (!issue) return;
  const error = createCoreError(
    CoreErrorType.InvalidInput,
    `本次包含${issue.imageCount}张图片，模型最多允许${issue.maxImages}张，请移除图片后重试。`,
    { context: issue, recoverable: true },
  );
  error.code = issue.code;
  throw error;
}

/** 超限输入必须在reservation、queue及用户历史写入前拒绝，否则坏输入会进入后续每次请求。 */
export function validatePromptImageAttachments(
  this: AgentRuntimeInternal,
  attachments?: TurnState["attachments"],
  selection?: ModelSelection,
  requestDependencies?: ModelRequestDependencies,
): void {
  if (countImageAttachments(attachments) === 0) return;
  const model = createRuntimeModel(this, {
    selection: selection ?? this.getSessionModelSelection(),
    requestDependencies,
  });
  assertModelPromptImageLimit(model, attachments);
}
