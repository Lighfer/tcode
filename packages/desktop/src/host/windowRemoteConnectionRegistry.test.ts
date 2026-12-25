import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRemoteWorkspaceIdentity,
  windowHostRemoteWorkspaceDescriptorSchema,
  type RemoteTarget,
} from "@tcode/shared";
import { createWindowRemoteConnectionRegistry } from "./windowRemoteConnectionRegistry.js";

test("窗口远端会话只透传所属物理连接已注册的同步能力", async () => {
  let nextId = 0;
  const registry = createWindowRemoteConnectionRegistry({
    connect: async ({ target }) => ({
      services: {},
      ...(target.kind === "wsl" && target.distro === "Debian"
        ? { userConfigSync: true as const }
        : {}),
      dispose() {},
    }),
    createId: () => `session-${++nextId}`,
  });
  try {
    for (const distro of ["Debian", "Legacy"]) {
      const target: RemoteTarget = { kind: "wsl", distro };
      const descriptor = await registry.connect({
        requestId: distro,
        target,
        remoteAssets: {},
        workspacePath: "/work",
        workspaceIdentity: buildRemoteWorkspaceIdentity("/work", target),
      });
      const parsed = windowHostRemoteWorkspaceDescriptorSchema.parse(descriptor);
      assert.equal(parsed.userConfigSync, distro === "Debian" ? true : undefined);
      assert.equal(
        windowHostRemoteWorkspaceDescriptorSchema.safeParse({
          ...descriptor,
          userConfigSync: "true",
        }).success,
        false,
      );
    }
  } finally {
    await registry.dispose();
  }
});

test("连接注册表在上下线时通知变化，并从现有注册表列出在线连接与能力", async () => {
  const target: RemoteTarget = { kind: "ssh", host: "dev.example", port: 22, username: "coder" };
  const services = { managedWorktreeService: { tag: "remote" } };
  const capabilities = {
    managedWorktrees: true,
    managedWorktreeService: services.managedWorktreeService,
  };
  let changedCount = 0;
  let nextId = 0;
  let closeConnection:
    | ((event: { exitCode: number | null; signal: string | null }) => void)
    | undefined;
  const registry = createWindowRemoteConnectionRegistry<typeof services, typeof capabilities>({
    connect: async () => {
      const closeListeners = new Set<
        (event: { exitCode: number | null; signal: string | null }) => void
      >();
      closeConnection = (event) => {
        for (const listener of closeListeners) listener(event);
      };
      return {
        services,
        capabilities,
        dispose() {},
        onDidClose(listener) {
          closeListeners.add(listener);
          return { dispose: () => closeListeners.delete(listener) };
        },
      };
    },
    createId: () => `id-${++nextId}`,
    onConnectionsChanged: () => {
      changedCount += 1;
    },
  });
  try {
    const descriptor = await registry.connect({
      requestId: "request-1",
      target,
      remoteAssets: {},
      workspacePath: "/srv/app",
      workspaceIdentity: "remote:ssh:dev.example:/srv/app",
    });
    assert.equal(changedCount >= 1, true);
    const online = registry.listOnlineConnections();
    assert.equal(online.length, 1);
    assert.deepEqual(online[0]?.target, target);
    assert.equal(online[0]?.services, services);
    assert.equal(online[0]?.capabilities?.managedWorktrees, true);
    assert.equal(
      registry.resolveScopedServices({
        kind: "remote",
        remoteSessionId: descriptor.remoteSessionId,
        workspacePath: "/srv/app",
        workspaceIdentity: "remote:ssh:dev.example:/srv/app",
      }),
      services,
    );

    const beforeClose = changedCount;
    assert.ok(closeConnection);
    closeConnection({ exitCode: 1, signal: null });
    assert.equal(changedCount > beforeClose, true);
    assert.deepEqual(registry.listOnlineConnections(), []);
    assert.equal(registry.getSession(descriptor.remoteSessionId)?.state, "disconnected");
  } finally {
    await registry.dispose();
  }
});
