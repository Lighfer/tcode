import type { TCodeApp } from "../app/types.js";
import type { StartupCleanupHandle } from "../app/startup-resource-close.js";
import type { TCodeProtocolAgentDependencies } from "./server-types.js";

/** 持有 app 资源而非业务 session；临时 workspace app、尚未登记的 app 也归此 owner。 */
export class ProtocolRuntimeResources {
  private stopping = false;
  private readonly apps = new Set<TCodeApp | StartupCleanupHandle>();
  private closePromise?: Promise<void>;
  private readonly operations = new Set<Promise<unknown>>();

  constructor(
    private readonly factory: TCodeProtocolAgentDependencies["createTCodeApp"],
    private readonly releaseRegisteredApp?: (app: TCodeApp) => Promise<boolean>,
  ) {}

  /** 只读原集合的真实资源事实；初始化失败时不能把没有record误判成已经清理。 */
  hasSessionResources(sessionId: string): boolean {
    return [...this.apps].some(resource => resource.sessionId === sessionId);
  }

  /** 显式关闭的record尾部失败时保回同一owner；资源成功部分仍由App原flight去重。 */
  retainFailedSessionOwner(app: TCodeApp): void {
    this.apps.add(app);
  }

  /** 显式生命周期清理接管原集合的失败句柄；不通过controller回调，避免自己等待自己。 */
  async retrySessionCleanup(sessionId: string): Promise<void> {
    for (const resource of this.apps) {
      if (resource.sessionId !== sessionId) continue;
      await this.stopAppDirect(resource);
      this.apps.delete(resource);
    }
  }

  readonly create: TCodeProtocolAgentDependencies["createTCodeApp"] = (options) =>
    this.trackOperation(() => this.createOwned(options));

  private async createOwned(
    options: Parameters<TCodeProtocolAgentDependencies["createTCodeApp"]>[0],
  ): Promise<TCodeApp> {
    this.assertServing();
    // 同会话明确重试必须先释放上次失败取得的资源；创建并发仍由原会话 flight 准入。
    for (const resource of this.apps) {
      if (
        "kind" in resource &&
        resource.kind === "startup-cleanup" &&
        resource.sessionId === options?.sessionId
      ) {
        await resource.close();
        this.apps.delete(resource);
      }
    }
    this.assertServing();
    const app = await this.factory({
      ...options,
      onStartupCleanupFailed: (handle) => {
        this.apps.add(handle);
        options?.onStartupCleanupFailed?.(handle);
      },
    });
    const originalClose = app.close?.bind(app);
    let closing: Promise<void> | undefined;
    app.close = () => {
      closing ??= Promise.resolve()
        .then(async () => {
          await originalClose?.();
          this.apps.delete(app);
        })
        .catch((error) => {
          closing = undefined;
          throw error;
        });
      return closing;
    };
    this.apps.add(app);
    if (this.stopping) {
      // create 在 EOF 前开始、EOF 后返回时不能重新成为可用 session，也不能遗失资源。
      await this.stopApp(app);
      this.assertServing();
    }
    return app;
  }

  /** 登记进程所属的在途创建或清理；调用开始与登记处于同一同步片，错误仍交原调用方。 */
  trackOperation<T>(operation: () => Promise<T>): Promise<T> {
    this.assertServing();
    const work = operation();
    this.operations.add(work);
    void work.then(
      () => this.operations.delete(work),
      () => this.operations.delete(work),
    );
    return work;
  }

  assertServing(): void {
    if (this.stopping) throw new Error("TCode Protocol runtime is stopping");
  }

  close(): Promise<void> {
    this.stopping = true;
    this.closePromise ??= Promise.resolve()
      .then(async () => {
        const initial = new Set(this.apps);
        const results = await Promise.allSettled([...initial].map((app) => this.stopApp(app)));
        while (this.operations.size) await Promise.allSettled(this.operations);
        // 迟到创建若在自行关闭时失败仍留在集合，不能漏过本次进程释放结果。
        results.push(
          ...(await Promise.allSettled(
            [...this.apps].filter((app) => !initial.has(app)).map((app) => this.stopApp(app)),
          )),
        );
        const errors = results
          .filter((result) => result.status === "rejected")
          .map((result) => result.reason);
        if (errors.length) throw new AggregateError(errors, "Protocol apps shutdown failed");
      })
      .catch((error) => {
        this.closePromise = undefined;
        throw error;
      });
    return this.closePromise;
  }

  private async stopApp(app: TCodeApp | StartupCleanupHandle): Promise<void> {
    try {
      if (!("kind" in app) && await this.releaseRegisteredApp?.(app)) {
        this.apps.delete(app);
        return;
      }
      await this.stopAppDirect(app);
      this.apps.delete(app);
    } catch (error) {
      // App可能已完成而record尾部释放失败；原集合仍保留同一owner供显式重试。
      this.apps.add(app);
      throw error;
    }
  }

  private async stopAppDirect(app: TCodeApp | StartupCleanupHandle): Promise<void> {
    if ("kind" in app && app.kind === "startup-cleanup") {
      await app.close();
      this.apps.delete(app);
      return;
    }
    const ownedApp = app as TCodeApp;
    try {
      ownedApp.runtime.beginShutdown();
      ownedApp.runtime.stopActiveForegroundExecution?.({ reason: "Protocol runtime stopping" });
    } finally {
      await ownedApp.close?.();
    }
  }
}
