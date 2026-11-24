import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildRemoteWorkspaceIdentity,
  getRemoteWorkspaceHostIdentity,
  type IPlatformService,
  type RemoteTarget,
} from "@tcode/shared";
import type { IServiceAccessor } from "@tcode/services";
import type { ProjectSource } from "../src/project-sidebar/contract.js";
import { prepareProjectWorkspaceNavigation } from "../src/project-sidebar/prepareWorkspaceNavigation.js";
import {
  getRemoteWorkspaceSession,
  registerRemoteWorkspaceSession,
  setReconnectingRemoteWorkspaceKeys,
  unregisterRemoteWorkspaceSession,
} from "../src/store/remoteWorkspaceSessionStore.js";

const sessionId = "remote-session-wsl-test";
const workspacePath = "/root/demo";

function createPlatform(disposedSessionIds: string[]): IPlatformService {
  return {
    connectRemote: async () => ({ success: true, sessionId }),
    disposeRemoteSession: async (id: string) => {
      disposedSessionIds.push(id);
    },
  } as unknown as IPlatformService;
}

function createSource(target: RemoteTarget): ProjectSource {
  const identity = buildRemoteWorkspaceIdentity(workspacePath, target);
  const key = getRemoteWorkspaceHostIdentity(identity);
  assert.ok(key, `无法解析远端主机身份: ${identity}`);
  return {
    key,
    label: "测试远端",
    services: {} as IServiceAccessor,
    target,
    retainedRoots: [],
  };
}

/** 登记 Main 解析后的会话目标；这是连接成功后 Renderer 收到的权威目标。 */
function registerSession(target: RemoteTarget): void {
  registerRemoteWorkspaceSession({ sessionId, target, services: {} as IServiceAccessor });
}

test("旧 WSL 记录保存的是留空的原始目标：身份与实际连接不一致时明确失败并回收会话", async () => {
  const disposedSessionIds: string[] = [];
  registerSession({ kind: "wsl", distro: "Debian", user: "root" });

  try {
    await assert.rejects(
      prepareProjectWorkspaceNavigation({
        source: createSource({ kind: "wsl" }),
        workspacePath,
        platform: createPlatform(disposedSessionIds),
        isCurrent: () => true,
      }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /连接目标记录不完整/);
        assert.match(error.message, /项目身份=remote:wsl:default:\/root\/demo/);
        assert.match(error.message, /实际连接身份=remote:wsl:Debian:root:\/root\/demo/);
        assert.match(error.message, new RegExp(`sessionId=${sessionId}`));
        return true;
      },
    );

    assert.deepEqual(disposedSessionIds, [sessionId]);
    assert.ok(!getRemoteWorkspaceSession(sessionId), "失败后应注销已登记的会话");
  } finally {
    unregisterRemoteWorkspaceSession(sessionId);
  }
});

test("WSL 记录已是规范目标时正常返回会话与身份", async () => {
  const target: RemoteTarget = { kind: "wsl", distro: "Debian", user: "root" };
  const disposedSessionIds: string[] = [];
  registerSession(target);

  try {
    const result = await prepareProjectWorkspaceNavigation({
      source: createSource(target),
      workspacePath,
      platform: createPlatform(disposedSessionIds),
      isCurrent: () => true,
    });

    assert.deepEqual(result, {
      workspacePath,
      workspaceIdentity: "remote:wsl:Debian:root:/root/demo",
      remoteSessionId: sessionId,
    });
    assert.deepEqual(disposedSessionIds, []);
    assert.ok(getRemoteWorkspaceSession(sessionId));
  } finally {
    unregisterRemoteWorkspaceSession(sessionId);
  }
});

test("SSH 目标不做 WSL 身份比较", async () => {
  const target: RemoteTarget = { kind: "ssh", host: "build-host", username: "dev" };
  registerSession(target);

  try {
    const result = await prepareProjectWorkspaceNavigation({
      source: createSource(target),
      workspacePath,
      platform: createPlatform([]),
      isCurrent: () => true,
    });

    assert.equal(result?.remoteSessionId, sessionId);
    assert.equal(result?.workspaceIdentity, buildRemoteWorkspaceIdentity(workspacePath, target));
  } finally {
    unregisterRemoteWorkspaceSession(sessionId);
  }
});

test("重连进行中先等待 key 离开再决定复用或建连，代际被取代时退出且不发起重复连接", async () => {
  const target: RemoteTarget = { kind: "ssh", host: "gate-host", username: "dev" };
  const identity = buildRemoteWorkspaceIdentity(workspacePath, target);
  const reconnectingSessionId = "remote-session-reconnected";
  let connectCount = 0;
  const disposedSessionIds: string[] = [];
  const platform = {
    connectRemote: async () => {
      connectCount += 1;
      return { success: true, sessionId };
    },
    disposeRemoteSession: async (id: string) => {
      disposedSessionIds.push(id);
    },
  } as unknown as IPlatformService;

  setReconnectingRemoteWorkspaceKeys([identity]);
  try {
    const pendingNavigation = prepareProjectWorkspaceNavigation({
      source: createSource(target),
      workspacePath,
      platform,
      isCurrent: () => true,
    });

    await Promise.resolve();
    assert.equal(connectCount, 0, "重连尚未结束前不得提前发起 connectRemote");

    registerRemoteWorkspaceSession({
      sessionId: reconnectingSessionId,
      target,
      services: {} as IServiceAccessor,
    });
    const { bindRemoteWorkspaceIdentity } =
      await import("../src/store/remoteWorkspaceSessionStore.js");
    bindRemoteWorkspaceIdentity(identity, reconnectingSessionId);
    setReconnectingRemoteWorkspaceKeys([]);

    const reused = await pendingNavigation;
    assert.equal(connectCount, 0, "重连已产出在线会话时应直接复用");
    assert.deepEqual(reused, {
      workspacePath,
      workspaceIdentity: identity,
      remoteSessionId: reconnectingSessionId,
    });

    // 并发重连 B 加入与退出时，只要 A 仍在重连列表，等待 A 的导航不得提前放行或触发 connectRemote。
    setReconnectingRemoteWorkspaceKeys([identity]);
    const otherIdentity = buildRemoteWorkspaceIdentity("/root/other", target);
    const concurrentPending = prepareProjectWorkspaceNavigation({
      source: createSource(target),
      workspacePath,
      platform,
      isCurrent: () => true,
    });
    setReconnectingRemoteWorkspaceKeys([identity, otherIdentity]);
    await Promise.resolve();
    setReconnectingRemoteWorkspaceKeys([identity]);
    await Promise.resolve();
    assert.equal(connectCount, 0, "并发重连 B 变化时 A 仍应保持等待");
    setReconnectingRemoteWorkspaceKeys([]);
    const concurrentResult = await concurrentPending;
    assert.equal(concurrentResult?.remoteSessionId, reconnectingSessionId);
    assert.equal(connectCount, 0);

    // 若在等待重连期间请求代际已失效，放行后直接放弃且不建连。
    let active = true;
    setReconnectingRemoteWorkspaceKeys([identity]);
    const supersededNavigation = prepareProjectWorkspaceNavigation({
      source: createSource(target),
      workspacePath,
      platform,
      isCurrent: () => active,
    });
    active = false;
    setReconnectingRemoteWorkspaceKeys([]);
    assert.equal(await supersededNavigation, null);
    assert.equal(connectCount, 0);
    assert.deepEqual(disposedSessionIds, []);
  } finally {
    setReconnectingRemoteWorkspaceKeys([]);
    unregisterRemoteWorkspaceSession(reconnectingSessionId);
    unregisterRemoteWorkspaceSession(sessionId);
  }
});

test("useRemoteWorkspaceHistory 将重连列表同步与卸载清空拆为独立 effect", async () => {
  const historySource = await readFile(
    join(dirname(fileURLToPath(import.meta.url)), "../src/root/useRemoteWorkspaceHistory.ts"),
    "utf8",
  );
  assert.match(
    historySource,
    /useLayoutEffect\(\(\) => \{\s*syncStoreReconnectingKeys\(reconnectingRemoteWorkspaceKeys\);\s*\}, \[reconnectingRemoteWorkspaceKeys\]\);/u,
  );
  assert.match(
    historySource,
    /useLayoutEffect\(\s*\(\) => \(\) => \{\s*syncStoreReconnectingKeys\(\[\]\);\s*\},\s*\[\],\s*\);/u,
  );
});
