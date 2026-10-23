import { CoreErrorType, isCoreError, type Model, type TraceContext } from "@tcode/contracts";
import type { PermissionDecisionResult } from "../../permission/service.js";
import type { ToolEntry } from "../types.js";
import type { HookRunResult } from "../../hooks/index.js";
import type { ToolExecutorDeps, ToolPermissionReviewResult } from "./types.js";

const REVIEWABLE_RULES = new Set(["mode.build.highRisk", "mode.build.sideEffect"]);
const MAX_INPUT_LENGTH = 24_000;

/**
 * 仅收窄 edit 模式原本需要询问的常规调用。项目规则、Hook、计划和工具强制确认仍由原流程拥有；
 * 代审没有自己的允许列表或队列，也不会向 broker 写一条等待用户的虚假请求。
 */
export async function reviewPermissionDecision(input: {
  deps: ToolExecutorDeps;
  decision: PermissionDecisionResult;
  entry: ToolEntry;
  executionInput: unknown;
  hooks: HookRunResult;
  workingDirectory: string;
  model?: Model;
  toolName: string;
  traceContext: TraceContext;
  signal?: AbortSignal;
}): Promise<PermissionDecisionResult> {
  const { deps, decision, signal } = input;
  if (
    decision.mode !== "edit" ||
    decision.decision !== "ask" ||
    decision.alwaysAsk ||
    decision.approvalMode === "user-once" ||
    !REVIEWABLE_RULES.has(decision.ruleId) ||
    input.hooks.permissionBehavior === "ask" ||
    deps.sessionModePort?.isPlanEnabled?.() ||
    !deps.reviewPermission
  )
    return decision;

  signal?.throwIfAborted();
  const inputJson = JSON.stringify(input.executionInput);
  // 不截断脚本：被截去的尾部可能包含真实副作用，不能依据部分输入授权完整命令。
  if (!inputJson || inputJson.length > MAX_INPUT_LENGTH) return decision;
  const startedAt = Date.now();
  let review: ToolPermissionReviewResult;
  try {
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    let abortListener: (() => void) | undefined;
    try {
      const cancellation = new Promise<never>((_, reject) => {
        abortListener = () => reject(controller.signal.reason);
        controller.signal.addEventListener("abort", abortListener, { once: true });
        if (controller.signal.aborted) abortListener();
      });
      review = await Promise.race([
        deps.reviewPermission({
          model: input.model,
          toolName: input.toolName,
          toolDescription: input.entry.capability,
          inputJson,
          workingDirectory: input.workingDirectory,
          workspaceRoot: deps.getWorkspaceRoot(),
          riskLevel: decision.riskLevel,
          sideEffectScope: decision.sideEffectScope,
          traceContext: input.traceContext,
          signal: controller.signal,
        }),
        cancellation,
      ]);
    } finally {
      signal?.removeEventListener("abort", abort);
      if (abortListener) controller.signal.removeEventListener("abort", abortListener);
      controller.abort();
    }
  } catch (error) {
    // 代审不可用只表示仍需人工确认，不能当作允许；用户取消则必须立即收口。
    signal?.throwIfAborted();
    if (isCoreError(error) && error.type === CoreErrorType.ToolCancelled) throw error;
    deps.logger?.warn("模型代审未能返回有效结论，继续请求用户确认", {
      event: "tool.permission.model_review_unavailable",
      toolName: input.toolName,
      durationMs: Date.now() - startedAt,
    });
    return decision;
  }
  signal?.throwIfAborted();
  if (
    !review ||
    review.decision !== "allow" ||
    typeof review.reason !== "string" ||
    !review.reason.trim() ||
    review.reason.length > 512
  )
    return decision;

  deps.logger?.info("模型代审已允许本次工具调用", {
    event: "tool.permission.model_review_allowed",
    toolName: input.toolName,
    durationMs: Date.now() - startedAt,
  });
  return {
    ...decision,
    allowed: true,
    decision: "allow",
    escalated: false,
    ruleId: "mode.edit.modelReview",
    reason: review.reason,
  };
}
