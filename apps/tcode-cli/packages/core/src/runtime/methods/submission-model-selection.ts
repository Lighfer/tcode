import type { ModelSelection, TraceContext, TurnInputIntentMetadata } from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import type { ModelExecutionContext } from "../types.js";
import { cloneModelSelection } from "../model-selection.js";
import { persistRuntimeModelSelection } from "./runtime-model-selection-persistence.js";

// CommandInbox 仍拥有输入；这里只记录模型投影已应用的接纳顺序，阻止旧执行回写。
const admissions = new WeakMap<
  AgentRuntimeInternal,
  { sequence: number; commandId: string; persisted: Promise<void> }
>();
// 仅用于 ModelSelected 展示，不参与执行模型选择。
const published = new WeakMap<AgentRuntimeInternal, ModelSelection | undefined>();

/** 输入接纳时更新续跑选择；持久化按接纳顺序串行，消费旧输入不回退新选择。 */
export function acceptSubmissionModelSelection(
  runtime: AgentRuntimeInternal,
  intent: TurnInputIntentMetadata | undefined,
  _trace: TraceContext,
  execution?: Pick<ModelExecutionContext, "selectionScope">,
): Promise<void> {
  if (execution?.selectionScope === "execution" || !intent?.modelSelection)
    return Promise.resolve();
  const previous = admissions.get(runtime);
  if (
    previous &&
    (previous.commandId === intent.sourceCommandId ||
      (Number.isFinite(intent.admissionSeq) && intent.admissionSeq <= previous.sequence))
  )
    return previous.persisted;
  if (!published.has(runtime)) published.set(runtime, runtime.getSessionModelSelection());
  const selection = cloneModelSelection(intent.modelSelection);
  runtime.setSessionModelSelection(selection);
  const persisted = (previous?.persisted ?? Promise.resolve()).then(async () => {
    if (runtime.sessionPersisted !== false) await persistRuntimeModelSelection(runtime, selection);
  });
  admissions.set(runtime, {
    sequence: Number.isFinite(intent.admissionSeq)
      ? intent.admissionSeq
      : (previous?.sequence ?? 0),
    commandId: intent.sourceCommandId,
    persisted,
  });
  return persisted;
}

/** 显示层记录已发布的执行模型，返回上次展示值；不修改会话默认选择。 */
export function recordPublishedModelSelection(
  runtime: AgentRuntimeInternal,
  selection: ModelSelection,
): ModelSelection | undefined {
  const previous = published.get(runtime);
  published.set(runtime, cloneModelSelection(selection));
  return previous;
}
