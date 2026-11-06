import { executionStateSchema, resolveExecutionState } from "@tcode/shared";
import {
  SESSION_ENTRY_EXECUTION_STATE,
  SessionEventType,
  type SessionEvent,
  type SessionInfo,
} from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import type { ResumeSessionOptions } from "../types.js";
import { constrainLegacyProjectMode } from "./project-identity-mode.js";

/** 会话恢复的模式顺序只有一个出口：显式调用、原会话状态、旧来源约束、父权限上限。 */
export async function restoreRuntimeExecutionState(
  runtime: AgentRuntimeInternal,
  session: SessionInfo,
  restoredEvents: SessionEvent[],
  options?: ResumeSessionOptions,
): Promise<void> {
  const modeEvents = restoredEvents.filter(
    (event) =>
      event.type === SessionEventType.SessionCreated ||
      event.type === SessionEventType.SessionModeChanged,
  );
  const restoredMode =
    modeEvents.length > 0 ? runtime.eventReducer.reduce(modeEvents).mode : undefined;
  const mode = options?.modeOverride ?? restoredMode ?? session.permission?.mode;
  // checkpoint/rewind事件不携带mode；不能把它们的存在误当成默认build的授权来源。
  if (mode !== undefined) Object.assign(runtime.config, resolveExecutionState({ mode }));
  const entries = await runtime.sessionStore?.sessionEntries?.({
    sessionID: session.id,
    type: SESSION_ENTRY_EXECUTION_STATE,
  });
  const saved = executionStateSchema.safeParse(entries?.at(-1)?.data);
  if (saved.success && options?.modeOverride === undefined)
    Object.assign(runtime.config, saved.data);
  await constrainLegacyProjectMode(runtime, session, entries?.at(-1), options?.modeOverride);
  // 子会话可能曾以更宽权限落盘；本次父会话重算的完整状态最后生效。
  if (options?.executionStateOverride)
    Object.assign(runtime.config, options.executionStateOverride);
}
