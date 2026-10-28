import {
  SESSION_ENTRY_WORK_MODE,
  SessionEventType,
  type SessionEntryInfo,
  type SessionId,
  type TurnInputIntentMetadata,
  type TraceContext,
} from "@tcode/contracts";
import { workModeSchema, type WorkMode } from "@tcode/shared";
import type { AgentRuntimeInternal } from "./internal.js";
import { rebuildContextPrefix } from "./methods/context-refresh.js";

const persisted = new WeakMap<AgentRuntimeInternal, Promise<void>>();

/** 只有成功准入/首轮执行边界调用；无 await，不能在 reservation 前制造第二条准入窗口。 */
export function bindSessionWorkMode(
  runtime: AgentRuntimeInternal,
  intent?: TurnInputIntentMetadata,
): void {
  if (runtime.config.workMode === undefined) {
    runtime.config.workMode = workModeSchema.parse(intent?.workMode ?? "coding");
    // 预热可能已经构造默认前缀；首发锁定后必须更新，不能沿用预热的编程身份。
    rebuildContextPrefix(runtime);
  }
  if (intent) intent.workMode = runtime.config.workMode;
}

export function buildWorkModeEntry(sessionId: SessionId, workMode: WorkMode): SessionEntryInfo {
  const timestamp = Date.now();
  return {
    id: `${sessionId}:work-mode`,
    sessionID: sessionId,
    type: SESSION_ENTRY_WORK_MODE,
    touchSession: false,
    time: { created: timestamp, updated: timestamp },
    data: workMode,
  };
}

/** 模式持久事实写成功后才发布投影；失败向上传播，不能带错误角色请求模型。 */
export async function persistSessionWorkMode(
  runtime: AgentRuntimeInternal,
  traceContext: TraceContext,
): Promise<void> {
  const mode = runtime.config.workMode;
  if (mode === undefined || !runtime.sessionStore?.saveSessionEntry) return;
  const pending = persisted.get(runtime);
  if (pending) return pending;
  const write = (async () => {
    await runtime.sessionStore!.saveSessionEntry!(buildWorkModeEntry(runtime.sessionId, mode));
    await runtime.appendEvent(
      runtime.createEvent(SessionEventType.SessionWorkModeLocked, { workMode: mode }, traceContext),
      traceContext,
    );
  })();
  persisted.set(runtime, write);
  try {
    await write;
  } catch (error) {
    persisted.delete(runtime);
    throw error;
  }
}

export async function restoreSessionWorkMode(runtime: AgentRuntimeInternal): Promise<void> {
  const entries = await runtime.sessionStore?.sessionEntries?.({
    sessionID: runtime.sessionId,
    type: SESSION_ENTRY_WORK_MODE,
  });
  const saved = workModeSchema.safeParse(entries?.at(-1)?.data);
  // 旧会话没有专属字段，不能借当前 UI 或 workspace 的模式改变历史角色。
  runtime.config.workMode = saved.success ? saved.data : "coding";
  if (saved.success) persisted.set(runtime, Promise.resolve());
}
