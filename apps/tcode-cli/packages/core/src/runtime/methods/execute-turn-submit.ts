import { acceptSubmissionModelSelection } from "./submission-model-selection.js";
import type { TurnState } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import type { ExecuteTurnOptions, TurnResult } from "../types.js";
import type { PromptRuntimeCommand } from "../command-queue.js";
import { createRuntimeCommandId } from "../command-queue.js";
import { enqueueCancellableRuntimeCommand } from "./runtime-command-submit.js";
import { validatePromptImageAttachments } from "./prompt-image-limit.js";
export async function executeTurn(
  this: AgentRuntimeInternal,
  input: string,
  attachments?: TurnState["attachments"],
  options?: ExecuteTurnOptions,
): Promise<TurnResult> {
  validatePromptImageAttachments.call(
    this,
    attachments,
    options?.intent?.modelSelection,
    options?.modelExecution?.requestDependencies,
  );
  return await enqueueCancellableRuntimeCommand<TurnResult, PromptRuntimeCommand>(this, {
    abortSignal: options?.abortSignal,
    onCommandAccepted: () => {
      void acceptSubmissionModelSelection(
        this,
        options?.intent,
        options?.traceContext ?? this.rootTraceContext,
        options?.modelExecution,
      ).catch((error) =>
        this.logger?.warn("已接纳输入的模型选择投影失败", { error: String(error) }),
      );
    },
    createCommand: ({ reject, resolve }) => ({
      attachments,
      createdAt: new Date(),
      id: createRuntimeCommandId(),
      input,
      mode: "prompt",
      options,
      priority: "next",
      reject,
      resolve,
      traceContext: options?.traceContext ?? this.rootTraceContext,
    }),
  });
}
