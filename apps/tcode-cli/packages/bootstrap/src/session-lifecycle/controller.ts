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
    return !entry.afterStartup && !entry.flight && entry.snapshot.state === "ready";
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
  dispose(sessionId: string, release?: () => Promise<void>, shouldRelease?: () => boolean): Promise<void> {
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
        await this.release(sessionId);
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
    if (entry.snapshot.state === "faulted" && operation !== "stop")
      return Promise.reject(
        new SessionLifecycleError("recoveryRequired", "会话资源尚未释放，请先重试关闭"),
      );
    const deferred = Promise.withResolvers<T>();
    entry.flight = { operation, promise: deferred.promise, workspace };
    entry.snapshot.lastError = null;
    void Promise.resolve()
      .then(work)
      .then(
        (value) => {
          entry.flight = undefined;
          deferred.resolve(value);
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
        },
      );
    return deferred.promise;
  }

  private async release(sessionId: string, initializationFailed = false, release?: () => Promise<void>): Promise<void> {
    const entry = this.entry(sessionId);
    this.transition(entry, "stopping");
    try {
      if (release) await release();
      else await this.host.release(sessionId, initializationFailed);
      entry.ownerWorkspace = undefined;
      this.transition(entry, "unloaded");
    } catch (error) {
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
