import {
  HookEventName,
  HookOnError,
  HookOutcome,
  traceContextToLogContext,
  type HookInput,
  type HookJSONOutput,
  type Logger,
} from "@tcode/contracts";
import type { HookRegistration } from "./types.js";
import { sanitizeHookDisplayText } from "./display-metadata.js";
/**
 * 放行也留痕：用户、项目、插件配置的 PreToolUse hook 放行一次工具调用记一条 info。原先只有
 * 拦截与失败落盘，一条静默放行一切的守卫在日志里与「没装守卫」无法区分。内置 hook 不记
 * （它们挂在别的事件上，且与消息流同量级）；只在配置了 PreToolUse hook 的工具调用上产生。
 */
export function logAllowedToolCall(
  logger: Logger | undefined,
  input: HookInput,
  hook: HookRegistration,
  hookIndex: number,
  durationMs: number,
): void {
  if (input.hookEventName !== HookEventName.PreToolUse) return;
  if (hook.sourceKind === undefined || hook.sourceKind === "internal") return;
  logger?.info("PreToolUse Hook 已放行工具调用", {
    ...traceContextToLogContext({
      traceId: input.traceId,
      sessionId: input.sessionId,
      turnId: input.turnId,
    }),
    durationMs,
    event: "hook.run.allowed",
    hookIndex,
    matcher: hook.matcher,
    module: "core.hooks",
    source: hook.source,
    sourceKind: hook.sourceKind,
    toolCallId: input.toolCallId,
    toolName: input.toolName,
  });
}

/**
 * `onError: "deny"` 只在 PreToolUse 上、且 hook 真的运行过并出错时生效。用户中断不算出错：
 * 把它变成拦截，会让「取消」看起来像策略拒绝。返回拦截理由；不拦截时返回 undefined。
 */
export function resolveDenyOnErrorReason(
  hook: HookRegistration,
  input: HookInput,
  outcome: HookOutcome,
  errorMessage: string,
): string | undefined {
  if (hook.onError !== HookOnError.Deny) return undefined;
  if (input.hookEventName !== HookEventName.PreToolUse) return undefined;
  if (outcome === HookOutcome.Cancelled) return undefined;
  return sanitizeHookDisplayText(
    `PreToolUse Hook 执行失败，按 onError="deny" 拦截本次工具调用： ${errorMessage}`,
  );
}

/** 与退出码 2 的拦截同形（configured-runner-callback.ts 的 createExitCodeBlockOutput）。 */
export function preToolUseDenyOutput(reason: string): HookJSONOutput {
  return {
    continue: false,
    reason,
    hookSpecificOutput: {
      hookEventName: HookEventName.PreToolUse,
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  };
}
