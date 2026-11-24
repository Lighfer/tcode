import type { TCodeWorkspaceRef } from "@tcode/shared";
import {
  SessionLifecycleError,
  type SessionLifecycleHost,
  type SessionLifecycleOperation,
  type SessionLifecycleSnapshot,
  type SessionLifecycleState,
} from "./contract.js";

interface Entry {
  snapshot: SessionLifecycleSnapshot;
  flight?: {
    operation: SessionLifecycleOperation;
    promise: Promise<unknown>;
    workspace?: TCodeWorkspaceRef;
  };
  afterStartup?: Promise<void>;
  idleRestart?: Promise<void>;
  /**
   * 上一次失败的释放动作，仅在 faulted 期间存在。再次打开按原样重试它：close、deactivate
   * 与初始化失败清理的语义各不相同，不能换成默认释放。
   */
  failedRelease?: () => Promise<void>;
  ownerWorkspace?: TCodeWorkspaceRef;
}

/** 每个session唯一物理操作owner；资源实际关闭仍委托App，失败保留句柄与显式重试资格。 */
export class SessionLifecycleController {
  private readonly entries = new Map<string, Entry>();
  constructor(private readonly host: SessionLifecycleHost) {}

  /** 只读操作事实，供pool等待同一flight，不执行第二条关闭路径。 */
  waitForOperation(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId);
    return (entry?.afterStartup ?? entry?.flight?.promise ?? Promise.resolve()).then(
      () => undefined,
    );
  }
  isOperating(sessionId: string): boolean {
    const entry = this.entries.get(sessionId);
    return Boolean(entry?.flight || entry?.afterStartup);
  }
  isReady(sessionId: string): boolean {
    const entry = this.entry(sessionId);
    return (
      !entry.idleRestart && !entry.afterStartup && !entry.flight && entry.snapshot.state === "ready"
    );
  }
  /** 自动重载只接管仍就绪的实例；在调用者最后一次同步检查与预留 flight 之间不得 await。 */
  restartIdle(sessionId: string): Promise<void> | undefined {
    const entry = this.entry(sessionId);
    if (entry.flight || !this.isReady(sessionId)) return undefined;
    const flight = this.restart(sessionId).finally(() => {
      entry.idleRestart = undefined;
    });
    entry.idleRestart = flight;
    return flight;
  }
  idleRestartInProgress(sessionId: string): Promise<void> | undefined {
    return this.entries.get(sessionId)?.idleRestart;
  }
  getState(sessionId: string): SessionLifecycleSnapshot {
    const state = this.entry(sessionId).snapshot;
    return { ...state, lastError: state.lastError ? { ...state.lastError } : null };
  }

  /** 创建和恢复共用原操作flight；完整初始化结果只由首次执行者产生，再交加入者。 */
  initialize<T>(
    sessionId: string,
    activate: () => Promise<T>,
    workspace?: TCodeWorkspaceRef,
    kind: "create" | "restore" = "restore",
  ): Promise<T> {
    const entry = this.entry(sessionId);
    const conflict = this.workspaceConflict(entry, workspace);
    if (conflict) return Promise.reject(conflict);
    if (entry.afterStartup)
      return Promise.reject(new SessionLifecycleError("conflict", "会话关闭已排队"));
    if (entry.flight?.operation === "stop")
      return entry.flight.promise.then(() => this.initialize(sessionId, activate, workspace, kind));
    return this.run(
      sessionId,
      "ensureReady",
      async () => {
        if (kind === "restore") await this.host.validateActivation(sessionId, workspace);
        if (kind === "create" && entry.snapshot.state === "ready")
          throw new SessionLifecycleError("conflict", "会话实例已经存在");
        if (entry.snapshot.state === "ready") return activate();
        // 上次关闭失败停在 faulted：预检通过后先重试那次释放，成功才继续创建新实例。
        // 此前 faulted 一律拒绝并要求“先重试关闭”，界面的重新连接又不带重试标记，只能重启应用。
        await this.retryFailedRelease(sessionId, entry);
        entry.ownerWorkspace = workspace;
        entry.snapshot.generation += 1;
        this.transition(entry, "starting");
        try {
          const result = await activate();
          this.transition(entry, "ready");
          return result;
        } catch (primary) {
          try {
            await this.release(sessionId, true);
          } catch (cleanupError) {
            this.host.onCleanupFailure?.(sessionId, primary, cleanupError);
          }
          throw primary;
        }
      },
      workspace,
    );
  }

  ensureReady(sessionId: string, workspace?: TCodeWorkspaceRef): Promise<void> {
    return this.initialize(
      sessionId,
      async () => {
        if (!(await this.host.exists(sessionId)))
          throw new SessionLifecycleError("sessionNotFound", `会话不存在：${sessionId}`);
        if (!this.host.hasRuntime(sessionId)) await this.host.activate(sessionId, workspace);
      },
      workspace,
    );
  }

  /** 创建中关闭保留同一entry的后续资格；不另建队列，不取消未完成的资源取得。 */
  dispose(
    sessionId: string,
    release?: () => Promise<void>,
    shouldRelease?: () => boolean,
  ): Promise<void> {
    const entry = this.entry(sessionId);
    if (entry.afterStartup) return entry.afterStartup;
    if (entry.flight?.operation === "stop") return entry.flight.promise as Promise<void>;
    if (entry.flight) {
      const after = () => {
        entry.afterStartup = undefined;
        return this.dispose(sessionId, release, shouldRelease);
      };
      entry.afterStartup = entry.flight.promise.then(after, after);
      return entry.afterStartup;
    }
    return this.run(sessionId, "stop", async () => {
      if (shouldRelease && !shouldRelease()) return;
      this.host.assertCanStop(sessionId);
      await this.release(sessionId, false, release);
    });
  }

  /** 同一操作覆盖先释放再激活，workspace预检必须早于第一个释放副作用。 */
  restart(sessionId: string, workspace?: TCodeWorkspaceRef): Promise<void> {
    return this.run(
      sessionId,
      "restart",
      async () => {
        await this.host.validateActivation(sessionId, workspace);
        this.host.assertCanStop(sessionId);
        // faulted 时沿用失败的释放动作；其他状态没有保留动作，走默认释放。
        await this.release(sessionId, false, this.entry(sessionId).failedRelease);
        this.entry(sessionId).snapshot.generation += 1;
        this.transition(this.entry(sessionId), "starting");
        await this.host.activate(sessionId, workspace);
        this.transition(this.entry(sessionId), "ready");
      },
      workspace,
    );
  }

  private run<T>(
    sessionId: string,
    operation: SessionLifecycleOperation,
    work: () => Promise<T>,
    workspace?: TCodeWorkspaceRef,
  ): Promise<T> {
    const entry = this.entry(sessionId);
    const conflict = this.workspaceConflict(entry, workspace);
    if (conflict) return Promise.reject(conflict);
    if (entry.afterStartup)
      return Promise.reject(new SessionLifecycleError("conflict", "会话关闭已排队"));
    if (entry.flight) {
      if (
        entry.flight.operation === operation ||
        (operation === "ensureReady" && entry.flight.operation === "restart")
      ) {
        const joined = entry.flight.promise as Promise<T>;
        return workspace && !entry.flight.workspace
          ? joined.then(async (value) => {
              await this.host.validateActivation(sessionId, workspace);
              return value;
            })
          : joined;
      }
      return Promise.reject(new SessionLifecycleError("conflict", "会话生命周期操作正在进行"));
    }
    const deferred = Promise.withResolvers<T>();
    entry.flight = { operation, promise: deferred.promise, workspace };
    entry.snapshot.lastError = null;
    void Promise.resolve()
      .then(work)
      .then(
        (value) => {
          entry.flight = undefined;
          deferred.resolve(value);
          this.host.onOperationSettled?.(sessionId);
        },
        (error) => {
          entry.flight = undefined;
          entry.snapshot.lastError = {
            operation,
            code: error instanceof SessionLifecycleError ? error.code : "operationFailed",
            message: error instanceof Error ? error.message : String(error),
          };
          this.publish(entry);
          deferred.reject(error);
          this.host.onOperationSettled?.(sessionId);
        },
      );
    return deferred.promise;
  }

  /** faulted 状态下重试保留的释放动作；其他状态无事可做。失败时错误原样上抛，状态保持 faulted。 */
  private async retryFailedRelease(sessionId: string, entry: Entry): Promise<void> {
    if (entry.snapshot.state !== "faulted") return;
    await this.release(sessionId, false, entry.failedRelease);
  }

  private async release(
    sessionId: string,
    initializationFailed = false,
    release?: () => Promise<void>,
  ): Promise<void> {
    const entry = this.entry(sessionId);
    const action = release ?? (() => this.host.release(sessionId, initializationFailed));
    this.transition(entry, "stopping");
    try {
      await action();
      entry.failedRelease = undefined;
      entry.ownerWorkspace = undefined;
      this.transition(entry, "unloaded");
    } catch (error) {
      // 保留这次动作，下一次打开或重启按原样重试。
      entry.failedRelease = action;
      this.transition(entry, "faulted");
      throw error;
    }
  }
  private workspaceConflict(
    entry: Entry,
    workspace?: TCodeWorkspaceRef,
  ): SessionLifecycleError | undefined {
    if (
      workspace &&
      [entry.flight?.workspace, entry.ownerWorkspace].some(
        (active) =>
          active &&
          (active.workspaceKey !== workspace.workspaceKey ||
            active.workspacePath !== workspace.workspacePath ||
            active.workspaceIdentity !== workspace.workspaceIdentity ||
            active.remoteSessionId !== workspace.remoteSessionId),
      )
    )
      return new SessionLifecycleError("conflict", "project.session-lineage-invalid");
    return undefined;
  }
  private transition(entry: Entry, state: SessionLifecycleState): void {
    entry.snapshot.state = state;
    this.publish(entry);
  }
  private publish(entry: Entry): void {
    entry.snapshot.revision += 1;
    this.host.onChange?.({ ...entry.snapshot });
  }
  private entry(sessionId: string): Entry {
    let entry = this.entries.get(sessionId);
    if (!entry) {
      entry = {
        snapshot: {
          sessionId,
          state: this.host.hasRuntime(sessionId) ? "ready" : "unloaded",
          generation: 0,
          revision: 0,
          lastError: null,
        },
      };
      this.entries.set(sessionId, entry);
    }
    return entry;
  }
}
