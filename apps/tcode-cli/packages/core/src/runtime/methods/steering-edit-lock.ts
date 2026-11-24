import { SessionEventType, createSessionEvent } from "../deps.js";
import type {
  PendingInputEditLock,
  TraceContext,
  TurnId,
  TurnInputIntentMetadata,
} from "../deps.js";
import { cloneModelSelection } from "../model-selection.js";
import { measureUtf8Bytes, previewInput } from "../helpers/index.js";
import type {
  EditPendingInputOptions,
  EditPendingInputResult,
  LockPendingInputEditResult,
} from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";

/** 解析待处理排队输入所在的目标 turn ID，先查内存队列再回退至事件投影。 */
export async function pendingInputTargetTurnId(
  runtime: AgentRuntimeInternal,
  pendingInputId: string,
): Promise<TurnId | undefined> {
  const active = runtime.activeTurn?.pendingInputs.find((item) => item.id === pendingInputId);
  if (active) return active.turnId;
  const projection = await runtime.rebuildProjection();
  return projection.pendingSteerInputs.find((item) => item.pendingInputId === pendingInputId)
    ?.targetTurnId;
}

/** 持久化会话排队输入的正文更新或队序重排位置。 */
export async function persistSessionInputUpdates(
  runtime: AgentRuntimeInternal,
  updates: Array<{ id: string; text?: string; queuePosition?: number }>,
): Promise<void> {
  await runtime.sessionStore?.updateSessionInputs?.({
    sessionID: runtime.sessionId,
    updates,
  });
}

/** 按编辑写回合成新 intent；缺省字段保留原值。 */
function editedIntent(
  intent: TurnInputIntentMetadata | undefined,
  options: EditPendingInputOptions,
): TurnInputIntentMetadata | undefined {
  if (!intent) return undefined;
  return {
    ...intent,
    ...(options.newText !== undefined ? { text: options.newText } : {}),
    ...(options.attachmentRefs ? { attachmentRefs: options.attachmentRefs } : {}),
    ...(options.conversationQuotes ? { conversationQuotes: options.conversationQuotes } : {}),
    ...(options.modelSelection
      ? { modelSelection: cloneModelSelection(options.modelSelection) }
      : {}),
    ...(options.mode ? { mode: options.mode } : {}),
    ...(options.planEnabled !== undefined ? { planEnabled: options.planEnabled } : {}),
  };
}

/** 编辑锁裁决：携带 editorId 必须仍持锁；未携带时不得改写他人冻结项。 */
function editLockVerdict(
  runtime: AgentRuntimeInternal,
  options: EditPendingInputOptions,
): "ok" | "editLocked" | "lockLost" {
  const lock = runtime.pendingInputEditLocks.get(options.pendingInputId);
  if (options.editorId !== undefined) {
    return lock?.editorId === options.editorId ? "ok" : "lockLost";
  }
  return lock ? "editLocked" : "ok";
}

/**
 * （v4 queue 单项编辑）：按 id 原地替换排队输入，重发 TurnSteerQueued（同 id）。
 * v4 reducer 的 onTurnSteerQueued 对同 id 原地更新（保位）。composer 编辑态的写回同时
 * 改附件与提交配置，并在同一调用释放编辑锁，不存在「已解锁但内容仍旧」的中间态。
 */
export async function editPendingInputById(
  this: AgentRuntimeInternal,
  options: EditPendingInputOptions & { traceContext: TraceContext },
): Promise<EditPendingInputResult> {
  const verdict = editLockVerdict(this, options);
  if (verdict !== "ok") return verdict;
  const activeTurn = this.activeTurn;
  const pendingInput = activeTurn?.pendingInputs.find((item) => item.id === options.pendingInputId);
  if (!activeTurn || !pendingInput) {
    // held 回落：held 项只在事件日志/投影，经投影定位后
    // 重发同 id TurnSteerQueued（v4 reducer 原地更新，保位）。
    const projection = await this.rebuildProjection();
    const held = projection.pendingSteerInputs.find(
      (item) => item.pendingInputId === options.pendingInputId,
    );
    if (!held) return "missing";
    const input = options.newText ?? held.input;
    if (options.newText !== undefined)
      await persistSessionInputUpdates(this, [{ id: held.pendingInputId, text: input }]);
    const intent = editedIntent(held.intent, options);
    const event = createSessionEvent(
      SessionEventType.TurnSteerQueued,
      this.sessionId,
      {
        pendingInputId: held.pendingInputId,
        input,
        inputPreview: previewInput(input),
        inputSize: measureUtf8Bytes(input),
        ...(held.commandKind ? { commandKind: held.commandKind } : {}),
        ...(intent ? { intent } : {}),
        ...(held.toolDisallowlist ? { toolDisallowlist: held.toolDisallowlist } : {}),
        ...(held.automationId ? { automationId: held.automationId } : {}),
        queueLength: projection.pendingSteerInputs.length,
        targetTurnId: held.targetTurnId,
      },
      {
        traceId: options.traceContext.traceId,
        turnId: held.targetTurnId,
      },
    );
    await this.appendEvent(event, options.traceContext);
    await releaseEditLockAfterEdit(this, held.pendingInputId, held.targetTurnId, options);
    return "edited";
  }
  if (options.newText !== undefined) {
    await persistSessionInputUpdates(this, [{ id: pendingInput.id, text: options.newText }]);
    pendingInput.input = options.newText;
  }
  // 编辑正文后必须同步 canonical text，否则结构化引用恢复时会显示旧正文。
  pendingInput.intent = editedIntent(pendingInput.intent, options);
  if (options.attachments) pendingInput.attachments = options.attachments;
  const event = createSessionEvent(
    SessionEventType.TurnSteerQueued,
    this.sessionId,
    {
      pendingInputId: pendingInput.id,
      queryId: pendingInput.queryId,
      input: pendingInput.input,
      inputPreview: previewInput(pendingInput.input),
      inputSize: measureUtf8Bytes(pendingInput.input),
      ...(pendingInput.commandKind ? { commandKind: pendingInput.commandKind } : {}),
      ...(pendingInput.delivery ? { delivery: pendingInput.delivery } : {}),
      ...(pendingInput.inputPresentation
        ? { inputPresentation: pendingInput.inputPresentation }
        : {}),
      ...(pendingInput.intent ? { intent: pendingInput.intent } : {}),
      ...(pendingInput.toolDisallowlist ? { toolDisallowlist: pendingInput.toolDisallowlist } : {}),
      ...(pendingInput.automationId ? { automationId: pendingInput.automationId } : {}),
      queueLength: activeTurn.pendingInputs.length,
      targetTurnId: activeTurn.turnId,
    },
    {
      traceId: activeTurn.traceContext.traceId,
      turnId: activeTurn.turnId,
    },
  );
  await this.appendEvent(event, options.traceContext);
  await releaseEditLockAfterEdit(this, pendingInput.id, activeTurn.turnId, options);
  return "edited";
}

async function releaseEditLockAfterEdit(
  runtime: AgentRuntimeInternal,
  pendingInputId: string,
  targetTurnId: TurnId,
  options: EditPendingInputOptions & { traceContext: TraceContext },
): Promise<void> {
  const lock = runtime.pendingInputEditLocks.get(pendingInputId);
  // 编辑期间锁可能已被其他端解除；只释放本次调用持有的锁。
  if (!lock || options.editorId === undefined || lock.editorId !== options.editorId) return;
  await commitEditLockRelease(runtime, pendingInputId, targetTurnId, options.traceContext);
}

/**
 * 解锁的唯一写入点（编辑提交与取消/解除共用）：先写解锁事件，成功后才删内存锁。
 * Bug 根因：曾先删内存锁再写事件，写入失败时投影仍显示锁、runtime 却已无锁，
 * 解除返回 false、删除/重排/立即发送的守卫失效。锁与事件同生同灭，失败无需回滚。
 */
async function commitEditLockRelease(
  runtime: AgentRuntimeInternal,
  pendingInputId: string,
  targetTurnId: TurnId,
  traceContext: TraceContext,
): Promise<void> {
  await appendPendingInputEditLock(runtime, { pendingInputId, targetTurnId, traceContext });
  runtime.pendingInputEditLocks.delete(pendingInputId);
}

async function appendPendingInputEditLock(
  runtime: AgentRuntimeInternal,
  options: {
    pendingInputId: string;
    editLock?: PendingInputEditLock;
    targetTurnId: TurnId;
    traceContext: TraceContext;
  },
): Promise<void> {
  const event = createSessionEvent(
    SessionEventType.TurnSteerEditLockChanged,
    runtime.sessionId,
    {
      pendingInputId: options.pendingInputId,
      targetTurnId: options.targetTurnId,
      ...(options.editLock ? { editLock: { ...options.editLock } } : {}),
    },
    { traceId: options.traceContext.traceId, turnId: options.targetTurnId },
  );
  await runtime.appendEvent(event, options.traceContext);
}

/**
 * composer 编辑态冻结：锁与 reservation 互斥，只对仍在队列中的项生效；
 * 同一编辑器重复加锁幂等。锁只活在当前 CLI 进程，不使用超时释放。
 */
export async function lockPendingInputEdit(
  this: AgentRuntimeInternal,
  options: {
    pendingInputId: string;
    editLock: PendingInputEditLock;
    traceContext: TraceContext;
  },
): Promise<LockPendingInputEditResult> {
  const decide = (): LockPendingInputEditResult | undefined => {
    if (this.pendingInputReservations.has(options.pendingInputId)) return "reserved";
    const current = this.pendingInputEditLocks.get(options.pendingInputId);
    if (current) return current.editorId === options.editLock.editorId ? "locked" : "lockedByOther";
    return undefined;
  };
  const early = decide();
  if (early) return early;
  const targetTurnId = await pendingInputTargetTurnId(this, options.pendingInputId);
  if (!targetTurnId) return "missing";
  // 上方 await 期间可能已被 reserve 或被其他编辑器抢先加锁，落锁前复查。
  const late = decide();
  if (late) return late;
  this.pendingInputEditLocks.set(options.pendingInputId, { ...options.editLock });
  try {
    await appendPendingInputEditLock(this, {
      pendingInputId: options.pendingInputId,
      editLock: options.editLock,
      targetTurnId,
      traceContext: options.traceContext,
    });
  } catch (error) {
    this.pendingInputEditLocks.delete(options.pendingInputId);
    throw error;
  }
  return "locked";
}

/** 解除编辑锁：发起端取消、刷新后自愈，或其他端在发起端离线时手动解除。无锁返回 false。 */
export async function releasePendingInputEdit(
  this: AgentRuntimeInternal,
  options: { pendingInputId: string; traceContext: TraceContext },
): Promise<boolean> {
  if (!this.pendingInputEditLocks.has(options.pendingInputId)) return false;
  const targetTurnId = await pendingInputTargetTurnId(this, options.pendingInputId);
  if (!targetTurnId) {
    // 项已被消费或删除时锁随项消失，无需再投影。
    this.pendingInputEditLocks.delete(options.pendingInputId);
    return true;
  }
  await commitEditLockRelease(this, options.pendingInputId, targetTurnId, options.traceContext);
  return true;
}

/** 读取指定排队输入当前的编辑锁副本。 */
export function getPendingInputEditLock(
  this: AgentRuntimeInternal,
  pendingInputId: string,
): PendingInputEditLock | undefined {
  const lock = this.pendingInputEditLocks.get(pendingInputId);
  return lock ? { ...lock } : undefined;
}
