import type { DynamicWorkflowMode, RemoteTarget } from "@tcode/shared";
import type { ITCodeAgentService } from "@tcode/services";

export interface RemoteDynamicWorkflowConnection {
  target: RemoteTarget;
  tcodeAgentService: Pick<ITCodeAgentService, "syncDynamicWorkflowUserMode">;
}

export type RemoteDynamicWorkflowSyncErrorHandler = (
  error: unknown,
  connection: RemoteDynamicWorkflowConnection,
) => void;

/**
 * 把动态工作流的用户选择推给远程 Host（docs/dynamic-workflow/launch.md「The user's choice」）。
 *
 * desktop-attached remote Host（SSH / WSL / Docker）读不到桌面的设置文件，选择只能由 desktop 推送：
 * 连接就绪、重连和本机设置变化都通过该调用进入远程 Agent 服务。
 * 单个连接失败（旧版本不认识该方法、连接已断）只上报，
 * 不影响其它连接，也不阻断远程连接建立。
 */
export async function pushDynamicWorkflowUserModeToRemoteHosts(
  connections: ReadonlyArray<RemoteDynamicWorkflowConnection>,
  mode: DynamicWorkflowMode | undefined,
  onError: RemoteDynamicWorkflowSyncErrorHandler,
): Promise<void> {
  await Promise.all(
    connections.map(async (connection) => {
      try {
        await connection.tcodeAgentService.syncDynamicWorkflowUserMode(mode ? { mode } : {});
      } catch (error) {
        onError(error, connection);
      }
    }),
  );
}

/**
 * 管理一个桌面窗口内远程工作区的动态工作流模式。
 *
 * 最新模式和版本只保存在本协调器。连接按远程 Agent 服务对象身份登记，同一连接串行推送。
 * 首次读取期间到达的新设置会使旧读取失效，推送到达较新版本后不会再落入旧值。
 * 单个连接调用失败由 onError 报告并记为已尝试当前版本，不影响其它连接。
 */
export function createRemoteDynamicWorkflowUserModeSync(options: {
  readCurrentMode: () => Promise<DynamicWorkflowMode | undefined>;
  onError: RemoteDynamicWorkflowSyncErrorHandler;
}): {
  forward(mode: DynamicWorkflowMode | undefined): Promise<void>;
  syncConnections(connections: readonly RemoteDynamicWorkflowConnection[]): Promise<void>;
} {
  interface ConnectionState {
    connection: RemoteDynamicWorkflowConnection;
    attemptedRevision: number;
    active: boolean;
    running?: Promise<void>;
  }

  const states = new Map<object, ConnectionState>();
  let desired: { mode: DynamicWorkflowMode | undefined; revision: number } | undefined;
  let revision = 0;
  let initialRead: Promise<void> | undefined;

  function pushConnection(state: ConnectionState): Promise<void> {
    if (state.running) return state.running;
    if (!state.active || !desired || state.attemptedRevision >= desired.revision) {
      return Promise.resolve();
    }
    state.running = (async () => {
      try {
        while (state.active && desired && state.attemptedRevision < desired.revision) {
          const target = desired;
          await pushDynamicWorkflowUserModeToRemoteHosts(
            [state.connection],
            target.mode,
            options.onError,
          );
          state.attemptedRevision = target.revision;
        }
      } finally {
        // 必须在 async 返回前同步释放，下一次 forward 才不会复用一个已经结束的 Promise。
        state.running = undefined;
      }
    })();
    return state.running;
  }

  async function ensureDesiredMode(): Promise<void> {
    if (desired) return;
    if (!initialRead) {
      const revisionAtStart = revision;
      initialRead = (async () => {
        const mode = await options.readCurrentMode();
        if (revision !== revisionAtStart) return;
        revision += 1;
        desired = { mode, revision };
      })().finally(() => {
        initialRead = undefined;
      });
    }
    await initialRead;
  }

  async function syncConnections(
    connections: readonly RemoteDynamicWorkflowConnection[],
  ): Promise<void> {
    const activeKeys = new Set<object>();
    for (const connection of connections) {
      const key = connection.tcodeAgentService;
      activeKeys.add(key);
      const existing = states.get(key);
      if (existing) {
        existing.connection = connection;
        existing.active = true;
      } else {
        states.set(key, { connection, attemptedRevision: 0, active: true });
      }
    }
    for (const key of Array.from(states.keys())) {
      if (!activeKeys.has(key)) {
        const state = states.get(key);
        if (state) state.active = false;
        states.delete(key);
      }
    }
    if (states.size === 0) return;

    await ensureDesiredMode();
    if (states.size === 0) return;
    await Promise.all(Array.from(states.values(), pushConnection));
  }

  async function forward(mode: DynamicWorkflowMode | undefined): Promise<void> {
    revision += 1;
    desired = { mode, revision };
    await Promise.all(Array.from(states.values(), pushConnection));
  }

  return { forward, syncConnections };
}
