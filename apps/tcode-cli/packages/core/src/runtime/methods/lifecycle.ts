import { disposeNodeReplSession } from "../../tool/handlers/node-repl.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { SessionEventType } from "../deps.js";

/** child 不再接收执行，但既有后台工作可以自然结束；释放完成后 owner 才能移除引用。 */
export function retire(this: AgentRuntimeInternal): Promise<void> {
  this.beginShutdown();
  this.retirement ??= (async () => {
    await this.drainMemoryExtractions(null);
    while (this.residencyBlockingWork.size > 0 || this.hasRunningBackgroundTasks()) {
      // 先订阅再检查/等待，避免 ledger 或 task 恰好归零时丢掉唯一一次通知。
      const changed = Promise.withResolvers<void>();
      const notify = () => changed.resolve();
      const unsubscribe = this.runtimeTaskRegistry.subscribe?.(notify);
      this.workChanged.add(notify);
      try {
        if (this.residencyBlockingWork.size > 0 || this.hasRunningBackgroundTasks())
          await changed.promise;
      } finally {
        unsubscribe?.();
        this.workChanged.delete(notify);
      }
    }
    await releaseRuntimeResources.call(this);
    await this.finishRuntimeRetirement();
  })().catch((error) => {
    this.retirement = undefined;
    throw error;
  });
  return this.retirement;
}

/** 强制停止所属工作；与自然释放共用资源关闭 flight，失败只重试仍未释放的资源。 */
export async function close(this: AgentRuntimeInternal): Promise<void> {
  try {
    await this.closeOwnedWork();
    await releaseRuntimeResources.call(this);
    await this.finishRuntimeRetirement();
  } catch (error) {
    throw new AggregateError([error], "Runtime cleanup failed");
  }
}

/** 仅由实际资源所有者在总关闭成功后调用；App可在关闭自有SQLite后发布独立资源事实。 */
export function finishRuntimeRetirement(this: AgentRuntimeInternal): Promise<void> {
  this.retirementEvent ??= Promise.resolve()
    .then(async () => {
      const event = this.createEvent(SessionEventType.RuntimeRetired, {}, this.rootTraceContext);
      await this.appendEvent(event, this.rootTraceContext);
    })
    .catch((error) => {
      this.retirementEvent = undefined;
      throw error;
    });
  return this.retirementEvent;
}

function releaseRuntimeResources(this: AgentRuntimeInternal): Promise<void> {
  this.resourceClose ??= this.closeBrowserSession().catch((error) => {
    this.resourceClose = undefined;
    throw error;
  });
  return this.resourceClose;
}

export function closeOwnedWork(this: AgentRuntimeInternal): Promise<void> {
  this.beginShutdown();
  this.stopActiveForegroundExecution({ reason: "session_closed" });
  this.ownedWorkClose ??= (async () => {
    const results = await Promise.allSettled([
      this.subagentPort?.close?.(),
      this.cancelRunningRuntimeBackgroundTasks({ reason: "session_closed" }),
      this.drainMemoryExtractions(null),
    ]);
    // 既有 ledger 还包含 title、MCP startup、工具 part 和 turn 收尾；关闭不能只观察计数。
    while (this.residencyBlockingWork.size > 0) {
      await Promise.allSettled(this.residencyBlockingWork);
    }
    const errors = results.flatMap((result) =>
      result.status === "rejected" ? [result.reason] : [],
    );
    if (errors.length) throw new AggregateError(errors, "Session owned work cleanup failed");
  })().catch((error) => {
    // 子 owner 保留失败句柄；重试必须重新进入它，而不是永久返回旧 rejection。
    this.ownedWorkClose = undefined;
    throw error;
  });
  return this.ownedWorkClose;
}

/** 释放当前Runtime的REPL和浏览器会话，失败保留给上层显式重试。 */
export async function closeBrowserSession(this: AgentRuntimeInternal): Promise<void> {
  this.beginShutdown();
  disposeNodeReplSession(this.sessionId);
  try {
    await this.browserControlPort?.closeSession?.({
      sessionId: this.sessionId,
      traceContext: this.rootTraceContext,
    });
  } catch (error) {
    // 清理失败必须传播，由外层并行释放其他资源；不能把未释放的浏览器标记为成功。
    this.logger?.warn("Browser session cleanup failed", {
      error: error instanceof Error ? error.message : String(error),
      event: "browser.session_cleanup.failed",
    });
    throw error;
  }
}

/** 同步封闭准入并取消所属工作；此方法幂等，不代表资源已经释放。 */
export function beginShutdown(this: AgentRuntimeInternal): void {
  // ExecutionPort.close() 会把后台 Bash 收口为 cancelled；若允许
  // teardown terminal event 再唤醒模型，并与随后关闭的 session store 竞态。
  this.shuttingDown = true;
  this.shutdownController.abort(new Error("Session runtime closed"));
  this.subagentStallReminder?.dispose();
  for (const command of this.runtimeCommandQueue.snapshot()) {
    this.runtimeCommandQueue.removeById(command.id);
    if ("reject" in command) command.reject(this.shutdownSignal.reason);
  }
  this.memoryRecallPrefetch?.abortController.abort();
  // 关闭单个 session 后进程仍存活，
  // 因此必须先终止该 runtime 的 Extraction，不能只在超时后放弃等待。
  this.memoryExtractionScheduler?.shutdown();
}
/** 安装同一Runtime资源生命周期方法，不保存额外业务状态。 */
export function installRuntimeLifecycle(proto: Record<string, unknown>): void {
  Object.assign(proto, {
    close,
    retire,
    closeOwnedWork,
    closeBrowserSession,
    beginShutdown,
    finishRuntimeRetirement,
  });
}
