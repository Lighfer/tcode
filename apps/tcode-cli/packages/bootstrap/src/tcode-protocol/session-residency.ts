// Session 常驻池的真实事实适配与去激活执行面。

import type { SessionId } from "@tcode/contracts";
import type {
  SessionDeactivationDecision,
  SessionResidentPoolHost,
} from "./session-resident-pool.js";
import type {
  TCodeProtocolAgentServerContext,
  TCodeProtocolSessionRecord,
} from "./server-types.js";
import { abortMcpUiToolCallsForSession, clearMcpUiAppToolsForSession } from "./mcp-ui/index.js";

interface SessionResidencyFinalizationOwner {
  residencyFinalizationCount?: number;
}

const residencyFinalizationWaiters = new WeakMap<
  SessionResidencyFinalizationOwner,
  Set<() => void>
>();

/** 等待本记录已登记的收尾工作全部归零（供插件自动重载观察）。 */
function waitForSessionResidencyFinalization(
  record: SessionResidencyFinalizationOwner,
): Promise<void> {
  if ((record.residencyFinalizationCount ?? 0) <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let waiters = residencyFinalizationWaiters.get(record);
    if (!waiters) {
      waiters = new Set();
      residencyFinalizationWaiters.set(record, waiters);
    }
    waiters.add(resolve);
  });
}

/**
 * residency lease 只覆盖 Bootstrap detached runner 的收尾窗口，避免 pool 回收仍在使用的
 * record。Prompt admission 的 busy/idle authority 已归 Core；activeAbortController 仅是旧命令
 * 路径的兼容取消句柄，不能再作为 prompt 调度锁。
 */
function acquireSessionResidencyFinalization(
  record: SessionResidencyFinalizationOwner,
): () => void {
  record.residencyFinalizationCount = (record.residencyFinalizationCount ?? 0) + 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = Math.max(0, (record.residencyFinalizationCount ?? 1) - 1);
    record.residencyFinalizationCount = next;
    if (next === 0) {
      const waiters = residencyFinalizationWaiters.get(record);
      if (waiters) {
        residencyFinalizationWaiters.delete(record);
        for (const resolve of waiters) resolve();
      }
    }
  };
}

/** 同步登记 lease，再启动 detached runner；同步抛错和异步终态都保证释放。 */
export function runWithSessionResidencyFinalization<T>(
  record: SessionResidencyFinalizationOwner,
  run: () => Promise<T>,
): Promise<T> {
  const release = acquireSessionResidencyFinalization(record);
  try {
    return run().finally(release);
  } catch (error) {
    release();
    return Promise.reject(error);
  }
}

/**
 * 只释放 resident runtime，不删除任何持久 session/task 事实。
 *
 * 关闭完成前保留retiring record作为资源句柄，新的激活由唯一lifecycle flight阻挡；
 * pool只观察同一次释放，不提前摘除registry或另建物理关闭权威。
 */
export async function deactivateSessionRecord(
  context: TCodeProtocolAgentServerContext,
  sessionId: string,
): Promise<void> {
  const release = () => releaseSessionRecord(context, sessionId, "deactivate");
  if (context.sessionLifecycle) await context.sessionLifecycle.dispose(sessionId, release);
  else await release();
}

/** 生命周期owner唯一调用的实际资源释放；成功前保留原record，不能用空registry伪装清理成功。 */
export async function releaseSessionRecord(
  context: TCodeProtocolAgentServerContext,
  sessionId: string,
  mode: "close" | "deactivate" | "initialization-failed" | "shutdown" = "close",
): Promise<void> {
  const record = context.sessions.get(sessionId);
  if (!record) {
    if (
      mode === "initialization-failed" &&
      context.runtimeResources?.hasSessionResources(sessionId)
    )
      throw new Error("启动失败资源仍待显式清理");
    if (mode !== "initialization-failed")
      await context.runtimeResources?.retrySessionCleanup(sessionId);
    return;
  }
  // CommandInbox pin 的拒绝曾发生在 unsubscribe 之后，异常会留下仍在 registry
  // 但收不到 runtime event 的半清 record。所有可预检拒绝必须早于第一个副作用。
  if (mode === "deactivate") context.v4Gateway?.assertSessionRuntimeDeactivatable(sessionId);
  record.retiring = true;
  try {
    record.app.runtime.beginShutdown();
    abortMcpUiToolCallsForSession(sessionId);
    clearMcpUiAppToolsForSession(context, sessionId);
    await record.app.unsubscribeMcpResourcesForUi?.(`${sessionId}|`);
    await record.app.close?.();
    record.pluginReload?.dispose();
    record.unsubscribe?.();
    record.unsubscribe = undefined;
    if (context.sessions.get(sessionId) !== record) return;
    if (mode === "deactivate") context.v4Gateway?.deactivateSession(sessionId);
    else if (
      mode === "close" ||
      (mode === "initialization-failed" && !context.v4Gateway?.isSessionInitializing(sessionId))
    )
      context.v4Gateway?.disposeSession(sessionId);
    // 去激活后内存 event store 必须与“从未加载”等价。
    await record.eventStore.deleteSession(sessionId as SessionId);
    context.sessions.delete(sessionId);
    await context.deps?.sessionStore?.unregisterSessionRuntime?.(sessionId as SessionId);
  } catch (error) {
    // 显式关闭与EOF共用原集合；App完成不代表record尾部已经释放。
    context.runtimeResources?.retainFailedSessionOwner(record.app);
    throw error;
  }
}

/**
 * 会话是否忙：驻留阻塞工作、待处理交互或排队命令；未加载返回 null。
 * 彻底删除会话数据与 `session/releaseUnderDirectory` 共用同一判定。
 */
export function readSessionBusyState(
  context: TCodeProtocolAgentServerContext,
  sessionId: string,
): "busy" | "idle" | null {
  const facts = createSessionResidentPoolHost(context).readResidencyFacts(sessionId);
  if (!facts) return null;
  return facts.hasResidencyBlockingWork || facts.hasPendingInteractions || facts.hasQueuedCommands
    ? "busy"
    : "idle";
}

export function createSessionResidentPoolHost(
  context: TCodeProtocolAgentServerContext,
): SessionResidentPoolHost {
  return {
    deactivate: (sessionId) => deactivateSessionRecord(context, sessionId),
    onOperationsReleased: (id) => context.sessions.get(id)?.pluginReload?.check(),
    listSessionIds: () => [...context.sessions.keys()],
    readResidencyFacts: (sessionId) => {
      const record = context.sessions.get(sessionId);
      if (!record) return null;
      return {
        hasPendingInteractions: context.v4Interactions.hasPendingForSession(sessionId),
        hasQueuedCommands: context.v4Gateway?.hasResidencyBlockingCommands(sessionId) ?? false,
        hasLegacySubscriber: record.legacyStreamSubscribed === true,
        // active/queue 与 registry background task 不能覆盖 title、MCP、memory
        // 等 detached work；统一查询由 runtime 维护，协议 finalization 只补协议所有权。
        hasResidencyBlockingWork:
          record.retiring === true ||
          context.sessionLifecycle?.isOperating(sessionId) === true ||
          record.activeAbortController !== undefined ||
          (record.residencyFinalizationCount ?? 0) > 0 ||
          record.app.runtime.hasResidencyBlockingWork(),
        hasSubscribers: context.v4Gateway?.hasConversationSubscribers(sessionId) ?? false,
        lastActivityAt: record.updatedAt,
        // 协议immediate只控制可见性；Core首条活动前尚无可恢复行，不能丢弃唯一live实例。
        persisted: record.app.runtime.isSessionPersisted(),
      };
    },
    onDeactivated: (sessionId, decision) => {
      context.logger?.info("Session resident runtime deactivated", {
        ...deactivationLogContext(decision),
        event: "tcode_protocol.session.resident_deactivated",
        sessionId,
      });
    },
    onError: (sessionId, error, decision) => {
      context.logger?.warn("Session resident deactivation failed", {
        ...deactivationLogContext(decision),
        error: error instanceof Error ? error.message : String(error),
        event: "tcode_protocol.session.resident_deactivation_failed",
        sessionId,
      });
    },
  };
}

function deactivationLogContext(
  decision: SessionDeactivationDecision,
): Record<string, number | string> {
  return {
    highWaterCount: decision.highWaterCount,
    idleMs: decision.idleMs,
    idleTimeoutMs: decision.idleTimeoutMs,
    reason: decision.reason,
    residentCountBefore: decision.residentCountBefore,
    targetCount: decision.targetCount,
  };
}

/** 只登记本实例的意图，绝不能在安装工具内部 await 自己这一轮的结束。 */
export function requestPluginSessionReload(
  context: TCodeProtocolAgentServerContext,
  record: TCodeProtocolSessionRecord,
): void {
  const id = record.app.sessionId;
  if (context.sessions.get(id) !== record || record.pluginReload) return;
  const lifecycle = context.sessionLifecycle;
  const host = createSessionResidentPoolHost(context);
  let disposed = false;
  let checking = false;
  let revision = 0;
  let waitingForFinalization = false;
  const removeWorkListener = record.app.runtime.onResidencyWorkChanged(check);
  function dispose() {
    if (disposed) return;
    disposed = true;
    delete record.pluginReload;
    removeWorkListener();
  }
  function idle() {
    const facts = host.readResidencyFacts(id);
    return (
      !disposed &&
      context.sessions.get(id) === record &&
      facts?.persisted &&
      !facts.hasResidencyBlockingWork &&
      !facts.hasPendingInteractions &&
      !facts.hasQueuedCommands &&
      !context.sessionResidentPool?.operationCount(id)
    );
  }
  function check() {
    revision++;
    if (checking || disposed) return;
    checking = true;
    queueMicrotask(() => {
      void evaluate()
        .catch((error) => {
          // 读取安全事实失败时不冒险中断任务；后续显式重启仍由同一个生命周期处理。
          dispose();
          context.logger?.warn("Plugin session reload failed", { sessionId: id, error });
        })
        .finally(() => {
          checking = false;
          if (!disposed && evaluated !== revision) check();
        });
    });
  }
  let evaluated = 0;
  async function evaluate() {
    evaluated = revision;
    if (disposed) return;
    if (record.residencyFinalizationCount && !waitingForFinalization) {
      waitingForFinalization = true;
      void waitForSessionResidencyFinalization(record).then(() => {
        waitingForFinalization = false;
        check();
      });
    }
    if (!idle()) return;
    const [goal, admitted] = await Promise.all([
      record.app.readTarget(),
      context.deps.sessionStore?.listSessionInputs?.({
        sessionID: id as SessionId,
        status: "admitted",
      }),
    ]);
    // DB 读取期间可以有新输入。丢弃过期读结果，并在同一同步片检查租约、取得 restart flight。
    if (evaluated !== revision || goal?.status === "active" || admitted?.length || !idle()) return;
    const flight = lifecycle?.restartIdle(id);
    if (flight) {
      dispose();
      await flight;
    }
  }
  record.pluginReload = { check, dispose };
  check();
}
