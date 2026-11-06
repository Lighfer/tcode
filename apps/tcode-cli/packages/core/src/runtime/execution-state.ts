import { resolveExecutionState, type ExecutionState } from "@tcode/shared";
import {
  SESSION_ENTRY_EXECUTION_STATE,
  SessionEventType,
  type TraceContext,
  type SessionId,
  type SessionEntryInfo,
  type SessionEvent,
  executionModeCommandReceiptSchema,
} from "@tcode/contracts";
import type { AgentRuntimeInternal } from "./internal.js";
import {
  unpublishedPermissionGrants,
  recoverPendingPermissionGrant,
} from "./permission-grant-recovery.js";
import { readProjectIdentityUpgrade } from "./helpers/project-identity-mode.js";

export function readRuntimeExecutionState(runtime: AgentRuntimeInternal): ExecutionState {
  return resolveExecutionState(runtime.config);
}

async function persistExecutionState(
  runtime: AgentRuntimeInternal,
  state = readRuntimeExecutionState(runtime),
  commandEvent?: SessionEvent,
): Promise<void> {
  if (!runtime.sessionStore?.saveSessionEntry) {
    if (
      runtime.sessionStore &&
      (await readProjectIdentityUpgrade(runtime.sessionStore, runtime.sessionId))
    ) {
      throw new Error("会话存储不支持持久化权限重新确认");
    }
    return;
  }
  if (!runtime.sessionPersisted) {
    const persisted = await runtime.sessionStore.getSession(runtime.sessionId);
    if (!persisted) return;
    // 恢复尚未水合时可有原父行；不能为了模式确认造新行，也不能借用未准入旧项目。
    if (persisted.projectID !== runtime.getProjectId())
      throw new Error("会话项目身份尚未安全恢复，无法保存模式选择");
  }
  const entry = buildExecutionStateEntry(runtime.sessionId, state);
  let commandReceipt: unknown;
  if (commandEvent) {
    commandReceipt = { projectID: runtime.getProjectId(), event: commandEvent };
  } else {
    const existing = await runtime.sessionStore.sessionEntries?.({
      sessionID: runtime.sessionId,
      type: SESSION_ENTRY_EXECUTION_STATE,
    });
    const data = existing?.at(-1)?.data as { commandReceipt?: unknown } | undefined;
    const receipt = executionModeCommandReceiptSchema.safeParse(data?.commandReceipt);
    if (
      receipt.success &&
      receipt.data.projectID === runtime.getProjectId() &&
      receipt.data.event.sessionId === runtime.sessionId &&
      receipt.data.event.payload.mode === state.mode
    ) {
      commandReceipt = receipt.data;
    }
  }
  // 命令来源与有效状态属于同一个快照；写入失败不能先让内存变成已授权模式。
  if (commandReceipt) entry.data = { ...state, commandReceipt };
  await runtime.sessionStore.saveSessionEntry(entry);
}

export function buildExecutionStateEntry(
  sessionId: SessionId,
  state: ExecutionState,
): SessionEntryInfo {
  const timestamp = Date.now();
  return {
    id: `${sessionId}:runtime-execution-state`,
    sessionID: sessionId,
    type: SESSION_ENTRY_EXECUTION_STATE,
    touchSession: false,
    time: { created: timestamp, updated: timestamp },
    data: state,
  };
}

/** 权限与 Plan 是一个已消费状态；保存失败不发布成功快照，也不提前改内存。 */
export async function applyRuntimeExecutionState(
  runtime: AgentRuntimeInternal,
  input: { mode?: string; planEnabled?: boolean },
  cause: {
    source: "command" | "tool" | "system";
    toolCallId?: string;
    traceContext?: TraceContext;
  },
): Promise<ExecutionState> {
  if (runtime.permissionFullAccessPending)
    throw new Error("Permission update is busy; retry mode change");
  if (unpublishedPermissionGrants.has(runtime)) await recoverPendingPermissionGrant(runtime);
  const previous = readRuntimeExecutionState(runtime);
  const next = resolveExecutionState(input, previous);
  if (next.mode === previous.mode && next.planEnabled === previous.planEnabled) return next;
  if (next.planEnabled && !previous.planEnabled) {
    const goal = await runtime.readSessionTargetForContext?.(
      cause.traceContext ?? runtime.rootTraceContext,
    );
    if (goal?.status === "active")
      throw new Error("Plan and Goal cannot be active at the same time.");
  }
  const trace = cause.traceContext ?? runtime.rootTraceContext;
  const event = runtime.createEvent(
    SessionEventType.SessionModeChanged,
    {
      ...next,
      previousMode: previous.mode,
      previousPlanEnabled: previous.planEnabled,
      source: cause.source,
      ...(cause.toolCallId ? { toolCallId: cause.toolCallId } : {}),
    },
    trace,
  );
  await persistExecutionState(runtime, next, cause.source === "command" ? event : undefined);
  runtime.config.mode = next.mode;
  runtime.config.planEnabled = next.planEnabled;
  // 后续收紧已替代完全访问；旧interaction不能再经live投影回填宽松草稿。
  if (next.mode !== "yolo") runtime.lastPermissionGrantId = undefined;
  if (previous.planEnabled !== next.planEnabled)
    runtime.needsPlanModeExitReminder = !next.planEnabled;
  await runtime.appendEvent(event, trace);
  return next;
}
