import type { AgentRuntime } from "@tcode/core";
import type { Logger, SessionId } from "@tcode/contracts";

/** 脚本工作流的资源账本；只持有所属Promise和子Runtime，不保存运行或任务业务状态。 */
export class ScriptWorkflowOwnership {
  private readonly shutdown = new AbortController();
  private readonly running = new Set<Promise<unknown>>();
  private readonly children = new Set<AgentRuntime>();
  private closePromise?: Promise<void>;

  /** 在同一同步片登记工作，成功或失败都释放账本，错误仍由原调用者处理。 */
  track<T>(work: Promise<T>): Promise<T> {
    this.running.add(work);
    void work.then(
      () => this.running.delete(work),
      () => this.running.delete(work),
    );
    return work;
  }

  /** 关闭后拒绝新操作；调用方取消与owner取消共同作用于本次执行。 */
  signal(signal?: AbortSignal): AbortSignal {
    this.shutdown.signal.throwIfAborted();
    return signal ? AbortSignal.any([signal, this.shutdown.signal]) : this.shutdown.signal;
  }

  /** 构造成功的子实例立即归入同一owner，创建后尚未执行也不能遗漏。 */
  addChild(runtime: AgentRuntime): void {
    this.children.add(runtime);
  }

  /** 业务结算与清理分开；失败保留句柄，成功结果不因清理失败被改写。 */
  async releaseChild(
    runtime: AgentRuntime,
    cancelled: boolean,
    logger: Logger | undefined,
    sessionId: SessionId,
  ): Promise<void> {
    const released = cancelled ? runtime.close() : runtime.retire();
    const release = released.then(
      () => {
        this.children.delete(runtime);
      },
      (error: unknown) =>
        logger?.warn("Workflow child resource cleanup pending", {
          event: "workflow.child.cleanup.pending",
          childSessionId: sessionId,
          error: error instanceof Error ? error.message : String(error),
        }),
    );
    if (cancelled || !runtime.hasResidencyBlockingWork()) await release;
  }

  /** 取消并等完所有真实工作，再释放仍归本owner的子资源；失败句柄留给下一次重试。 */
  close(): Promise<void> {
    this.shutdown.abort(new Error("Workflow runtime closed"));
    this.closePromise ??= (async () => {
      while (this.running.size) await Promise.allSettled(this.running);
      const results = await Promise.allSettled(
        [...this.children].map(async (runtime) => {
          await runtime.close();
          this.children.delete(runtime);
        }),
      );
      const errors = results.flatMap((result) =>
        result.status === "rejected" ? [result.reason] : [],
      );
      if (errors.length) throw new AggregateError(errors, "Workflow cleanup failed");
    })().catch((error) => {
      this.closePromise = undefined;
      throw error;
    });
    return this.closePromise;
  }
}
