import assert from "node:assert/strict";
import test from "node:test";
import type { DynamicWorkflowMode, RemoteTarget } from "@tcode/shared";
import {
  createRemoteDynamicWorkflowUserModeSync,
  type RemoteDynamicWorkflowConnection,
} from "./remoteDynamicWorkflowUserMode.js";
import {
  createWindowRemoteConnectionRegistry,
  type WindowRemoteConnectionCloseEvent,
} from "./windowRemoteConnectionRegistry.js";

type SyncParams = { mode?: DynamicWorkflowMode };

interface TestRemoteAgentService {
  syncDynamicWorkflowUserMode(params: SyncParams): Promise<void>;
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function deferredVoid() {
  let resolve!: () => void;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("等待条件超时");
}

function connectionFor(target: RemoteTarget, calls: SyncParams[]): RemoteDynamicWorkflowConnection {
  return {
    target,
    tcodeAgentService: {
      async syncDynamicWorkflowUserMode(params) {
        calls.push(params);
      },
    },
  };
}

test("首次连接读取当前模式，后续切换与重置发送精确载荷", async () => {
  const target: RemoteTarget = {
    kind: "ssh",
    host: "dev.example",
    port: 22,
    username: "coder",
  };
  const calls: SyncParams[] = [];
  let readCount = 0;
  const userModeSync = createRemoteDynamicWorkflowUserModeSync({
    async readCurrentMode() {
      readCount += 1;
      return "disabled";
    },
    onError(error) {
      throw error;
    },
  });

  await userModeSync.syncConnections([connectionFor(target, calls)]);
  assert.deepEqual(calls, [{ mode: "disabled" }]);

  for (const mode of ["onDemand", "alwaysOn", undefined] as const) {
    await userModeSync.forward(mode);
    assert.deepEqual(calls.at(-1), mode ? { mode } : {});
  }
  assert.equal(readCount, 1, "已有最新模式时不应重复读取设置");
});

test("首次设置读取与用户切换并发时，较新版本获胜且旧读取不得覆盖", async () => {
  const target: RemoteTarget = {
    kind: "ssh",
    host: "dev.example",
    port: 22,
    username: "coder",
  };
  const initialRead = deferred<DynamicWorkflowMode | undefined>();
  const calls: SyncParams[] = [];
  let readCount = 0;
  const userModeSync = createRemoteDynamicWorkflowUserModeSync({
    readCurrentMode() {
      readCount += 1;
      return initialRead.promise;
    },
    onError(error) {
      throw error;
    },
  });

  const registering = userModeSync.syncConnections([connectionFor(target, calls)]);
  assert.equal(readCount, 1);
  await userModeSync.forward("alwaysOn");
  assert.deepEqual(calls, [{ mode: "alwaysOn" }]);

  initialRead.resolve("disabled");
  await registering;
  assert.deepEqual(calls, [{ mode: "alwaysOn" }]);
  assert.equal(readCount, 1);
});

test("同一远程连接串行推送并把进行中到达的多次变化收敛到最新值", async () => {
  const target: RemoteTarget = {
    kind: "wsl",
    distro: "Ubuntu",
    user: "coder",
  };
  const firstCall = deferredVoid();
  const calls: Array<DynamicWorkflowMode | "reset"> = [];
  let activeCalls = 0;
  let maxActiveCalls = 0;
  const userModeSync = createRemoteDynamicWorkflowUserModeSync({
    async readCurrentMode() {
      return "disabled";
    },
    onError(error) {
      throw error;
    },
  });
  const connection: RemoteDynamicWorkflowConnection = {
    target,
    tcodeAgentService: {
      async syncDynamicWorkflowUserMode(params) {
        activeCalls += 1;
        maxActiveCalls = Math.max(maxActiveCalls, activeCalls);
        calls.push(params.mode ?? "reset");
        try {
          if (calls.length === 1) await firstCall.promise;
        } finally {
          activeCalls -= 1;
        }
      },
    },
  };

  const registering = userModeSync.syncConnections([connection]);
  await waitFor(() => calls.length === 1);
  const toOnDemand = userModeSync.forward("onDemand");
  const toAlwaysOn = userModeSync.forward("alwaysOn");
  const toReset = userModeSync.forward(undefined);
  await Promise.resolve();
  assert.deepEqual(calls, ["disabled"]);
  assert.equal(maxActiveCalls, 1);

  firstCall.resolve();
  await Promise.all([registering, toOnDemand, toAlwaysOn, toReset]);
  assert.deepEqual(calls, ["disabled", "reset"]);
  assert.equal(maxActiveCalls, 1, "同一连接不得并发发出可能逆序落地的调用");
});

test("单个旧远程服务不支持同步时报告错误且不阻止其它连接接收最新模式", async () => {
  const oldServiceError = Object.assign(
    new Error("Method not found: agent/syncDynamicWorkflowUserMode"),
    { code: -32601 },
  );
  const oldTarget: RemoteTarget = {
    kind: "ssh",
    host: "old.example",
    port: 22,
    username: "coder",
  };
  const newTarget: RemoteTarget = {
    kind: "ssh",
    host: "new.example",
    port: 22,
    username: "coder",
  };
  const newCalls: SyncParams[] = [];
  const failures: Array<{ error: unknown; connection: RemoteDynamicWorkflowConnection }> = [];
  const userModeSync = createRemoteDynamicWorkflowUserModeSync({
    async readCurrentMode() {
      return "disabled";
    },
    onError(error, connection) {
      failures.push({ error, connection });
    },
  });
  const oldConnection: RemoteDynamicWorkflowConnection = {
    target: oldTarget,
    tcodeAgentService: {
      async syncDynamicWorkflowUserMode() {
        throw oldServiceError;
      },
    },
  };
  const newConnection = connectionFor(newTarget, newCalls);

  await assert.doesNotReject(userModeSync.syncConnections([oldConnection, newConnection]));
  assert.deepEqual(newCalls, [{ mode: "disabled" }]);
  assert.equal(failures.length, 1);
  assert.equal(failures[0]?.error, oldServiceError);
  assert.equal(failures[0]?.connection, oldConnection);

  await userModeSync.forward("alwaysOn");
  assert.deepEqual(newCalls, [{ mode: "disabled" }, { mode: "alwaysOn" }]);
  assert.equal(failures.length, 2, "用户再次改变版本时应重试旧连接并继续报告错误");
});

test("窗口 registry 在连接就绪前完成当前模式推送，重连复用最新版本且不回推本地代理", async () => {
  interface RegistryServices {
    tcodeAgentService: TestRemoteAgentService;
  }
  type Registry = ReturnType<typeof createWindowRemoteConnectionRegistry<RegistryServices, never>>;

  const target: RemoteTarget = {
    kind: "ssh",
    host: "dev.example",
    port: 22,
    username: "coder",
  };
  const initialPush = deferredVoid();
  const firstCalls: SyncParams[] = [];
  const secondCalls: SyncParams[] = [];
  let connectCount = 0;
  let nextId = 0;
  let closeFirst!: (event: WindowRemoteConnectionCloseEvent) => void;
  let readCount = 0;
  let registry!: Registry;
  const listConnections = (): RemoteDynamicWorkflowConnection[] =>
    registry.listOnlineConnections().map(({ target, services }) => ({
      target,
      tcodeAgentService: services.tcodeAgentService,
    }));
  const userModeSync = createRemoteDynamicWorkflowUserModeSync({
    async readCurrentMode() {
      readCount += 1;
      return "disabled";
    },
    onError(error) {
      throw error;
    },
  });

  registry = createWindowRemoteConnectionRegistry<RegistryServices>({
    connect: async () => {
      const index = connectCount++;
      const closeListeners = new Set<(event: WindowRemoteConnectionCloseEvent) => void>();
      if (index === 0) {
        closeFirst = (event) => {
          for (const listener of closeListeners) listener(event);
        };
      }
      return {
        services: {
          tcodeAgentService: {
            async syncDynamicWorkflowUserMode(params) {
              if (index === 0) {
                firstCalls.push(params);
                await initialPush.promise;
              } else {
                secondCalls.push(params);
              }
            },
          },
        },
        dispose() {},
        onDidClose(listener) {
          closeListeners.add(listener);
          return { dispose: () => closeListeners.delete(listener) };
        },
      };
    },
    createId: () => `id-${++nextId}`,
    onConnectionReady: () => userModeSync.syncConnections(listConnections()),
    onConnectionsChanged: () => {
      void userModeSync.syncConnections(listConnections());
    },
  });

  try {
    let firstConnected = false;
    const firstConnect = registry
      .connect({
        requestId: "request-1",
        target,
        remoteAssets: {},
        workspacePath: "/srv/app",
        workspaceIdentity: "remote:ssh:dev.example:/srv/app",
      })
      .then((descriptor) => {
        firstConnected = true;
        return descriptor;
      });
    await waitFor(() => firstCalls.length === 1);
    await Promise.resolve();
    assert.equal(firstConnected, false, "首次推送结束前连接不得进入 ready");
    initialPush.resolve();
    await firstConnect;
    assert.equal(firstConnected, true);
    assert.deepEqual(firstCalls, [{ mode: "disabled" }]);

    await userModeSync.forward("alwaysOn");
    await userModeSync.forward(undefined);
    assert.deepEqual(firstCalls, [{ mode: "disabled" }, { mode: "alwaysOn" }, {}]);

    closeFirst({ exitCode: 0, signal: null });
    assert.deepEqual(registry.listOnlineConnections(), []);
    await registry.connect({
      requestId: "request-2",
      target,
      remoteAssets: {},
      workspacePath: "/srv/app",
      workspaceIdentity: "remote:ssh:dev.example:/srv/app",
    });
    assert.deepEqual(secondCalls, [{}], "重连应在 ready 前获得当前重置版本");
    assert.equal(readCount, 1, "已知最新版本后重连不再读取设置");

    let localSyncCalls = 0;
    const localAgentService: TestRemoteAgentService = {
      async syncDynamicWorkflowUserMode(params) {
        localSyncCalls += 1;
        await userModeSync.forward(params.mode);
      },
    };
    await localAgentService.syncDynamicWorkflowUserMode({ mode: "onDemand" });
    assert.equal(localSyncCalls, 1);
    assert.deepEqual(secondCalls, [{}, { mode: "onDemand" }]);
    assert.deepEqual(firstCalls, [{ mode: "disabled" }, { mode: "alwaysOn" }, {}]);
  } finally {
    initialPush.resolve();
    await registry.dispose();
  }
});
