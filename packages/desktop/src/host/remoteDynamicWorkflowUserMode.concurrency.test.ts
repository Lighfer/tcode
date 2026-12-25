import assert from "node:assert/strict";
import test from "node:test";
import type { DynamicWorkflowMode, RemoteTarget } from "@tcode/shared";
import {
  createRemoteDynamicWorkflowUserModeSync,
  type RemoteDynamicWorkflowConnection,
} from "./remoteDynamicWorkflowUserMode.js";

type SyncParams = { mode?: DynamicWorkflowMode };

const target: RemoteTarget = {
  kind: "ssh",
  host: "dev.example",
  port: 22,
  username: "coder",
};

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("等待条件超时");
}

test("推送收尾与新的 forward 落在相邻微任务时，仍发送最新版本", async () => {
  for (let depth = 0; depth <= 8; depth += 1) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: SyncParams[] = [];
    const userModeSync = createRemoteDynamicWorkflowUserModeSync({
      async readCurrentMode() {
        return "disabled";
      },
      onError(error) {
        throw error;
      },
    });
    const registering = userModeSync.syncConnections([
      {
        target,
        tcodeAgentService: {
          async syncDynamicWorkflowUserMode(params) {
            calls.push(params);
            if (calls.length === 1) await gate;
          },
        },
      },
    ]);
    await waitFor(() => calls.length === 1);

    let forwarding: Promise<void> | undefined;
    let chain = Promise.resolve();
    for (let step = 0; step < depth; step += 1) {
      chain = chain.then(() => undefined);
    }
    chain.then(() => {
      forwarding = userModeSync.forward("alwaysOn");
    });
    release();
    await registering;
    await waitFor(() => forwarding !== undefined);
    await forwarding;

    assert.deepEqual(
      calls,
      [{ mode: "disabled" }, { mode: "alwaysOn" }],
      `微任务深度 ${depth} 不得漏掉最后一次更新`,
    );
  }
});

test("已移除连接的旧循环不接收新版本，重连的新服务直接获得最新模式", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const firstCalls: SyncParams[] = [];
  const secondCalls: SyncParams[] = [];
  const userModeSync = createRemoteDynamicWorkflowUserModeSync({
    async readCurrentMode() {
      return "disabled";
    },
    onError(error) {
      throw error;
    },
  });
  const firstConnection: RemoteDynamicWorkflowConnection = {
    target,
    tcodeAgentService: {
      async syncDynamicWorkflowUserMode(params) {
        firstCalls.push(params);
        await gate;
      },
    },
  };
  const registering = userModeSync.syncConnections([firstConnection]);
  await waitFor(() => firstCalls.length === 1);

  await userModeSync.syncConnections([]);
  await userModeSync.forward("alwaysOn");
  release();
  await registering;
  await Promise.resolve();
  assert.deepEqual(firstCalls, [{ mode: "disabled" }]);

  await userModeSync.syncConnections([
    {
      target,
      tcodeAgentService: {
        async syncDynamicWorkflowUserMode(params) {
          secondCalls.push(params);
        },
      },
    },
  ]);
  assert.deepEqual(secondCalls, [{ mode: "alwaysOn" }]);
});
