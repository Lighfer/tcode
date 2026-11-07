import assert from "node:assert/strict";
import test from "node:test";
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
