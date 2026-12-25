import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import test from "node:test";
import { ServiceCollection } from "@tcode/services";
import {
  TCODE_VERSION,
  helloMessageSchema,
  serverRemoteInfoSchema,
  type RemoteTarget,
} from "@tcode/shared";
import type { IRemoteBackend, StdioStream } from "../src/remote/backend.js";
import { connectRemote } from "../src/remote/connect.js";
import { performHandshake } from "../src/remote/handshake.js";
import { closeHttpServerAndWait, createHttpServer } from "../src/http.js";

function createHandshakeStream(helloLine: string) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let written = "";
  stdin.on("data", (chunk: Buffer) => {
    written += chunk.toString("utf-8");
  });
  const stream: StdioStream = {
    stdin,
    stdout,
    stderr,
    onClose: () => ({ dispose() {} }),
  };
  setImmediate(() => {
    stdout.write(`${helloLine}\n`);
  });
  return {
    stream,
    getWritten: () => written,
  };
}

function createHello(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "tcode-hello",
    version: "1.2.3",
    platform: "linux",
    arch: "x64",
    pid: 4321,
    ...overrides,
  });
}

function createConnectBackend(helloLine: string): IRemoteBackend {
  return {
    detect: async () => ({ platform: "linux", arch: "x64" }),
    upload: async () => undefined,
    exec: async () => {
      const { stream } = createHandshakeStream(helloLine);
      return stream;
    },
    exists: async () => true,
    readFile: async () => "",
    dispose: () => undefined,
  };
}

test("helloMessageSchema 兼容旧 Host，接受字面量 true 并拒绝非法能力声明", () => {
  const oldHost = helloMessageSchema.safeParse({
    type: "tcode-hello",
    version: "1.0.0",
    platform: "linux",
    arch: "x64",
    pid: 1,
  });
  assert.equal(oldHost.success, true);
  if (oldHost.success) assert.equal(oldHost.data.capabilities, undefined);

  const supported = helloMessageSchema.safeParse({
    type: "tcode-hello",
    version: "1.0.0",
    platform: "linux",
    arch: "x64",
    pid: 1,
    capabilities: { managedWorktrees: true, futureCapability: "ignored" },
  });
  assert.equal(supported.success, true);
  if (supported.success) {
    assert.deepEqual(supported.data.capabilities, { managedWorktrees: true });
  }

  for (const invalid of [false, "true", 1, null]) {
    const result = helloMessageSchema.safeParse({
      type: "tcode-hello",
      version: "1.0.0",
      platform: "linux",
      arch: "x64",
      pid: 1,
      capabilities: { managedWorktrees: invalid },
    });
    assert.equal(result.success, false, `capabilities.managedWorktrees=${String(invalid)}`);
  }

  const info = serverRemoteInfoSchema.safeParse({
    serverId: "server-1",
    version: "1.0.0",
    protocolVersion: 1,
    authRequired: false,
    workspaces: [],
    capabilities: {
      desktopContinuous: true,
      websocketRpc: true,
      managedWorktrees: true,
    },
  });
  assert.equal(info.success, true);
  assert.equal(
    serverRemoteInfoSchema.safeParse({
      serverId: "server-1",
      version: "1.0.0",
      protocolVersion: 1,
      authRequired: false,
      workspaces: [],
      capabilities: { desktopContinuous: true, websocketRpc: true, managedWorktrees: false },
    }).success,
    false,
  );
});

test("performHandshake 接受旧/新 hello 并发送 ack，非法能力值带诊断拒绝", async () => {
  const oldHost = createHandshakeStream(createHello());
  const oldResult = await performHandshake(oldHost.stream, "client-old", 1000);
  assert.equal(oldResult.hello.capabilities, undefined);
  assert.deepEqual(JSON.parse(oldHost.getWritten().trim()), {
    type: "tcode-hello-ack",
    version: TCODE_VERSION,
    clientId: "client-old",
  });

  const supported = createHandshakeStream(
    createHello({ capabilities: { managedWorktrees: true } }),
  );
  const supportedResult = await performHandshake(supported.stream, "client-new", 1000);
  assert.deepEqual(supportedResult.hello.capabilities, { managedWorktrees: true });

  const invalid = createHandshakeStream(createHello({ capabilities: { managedWorktrees: false } }));
  await assert.rejects(
    performHandshake(invalid.stream, "client-invalid", 1000),
    /Invalid tcode-hello:.*managedWorktrees/u,
  );
});

test("远端同步能力独立于 worktree，旧端缺席且拒绝错误的显式声明", async () => {
  for (const value of [false, "true", 1, null]) {
    const invalid = createHandshakeStream(createHello({ capabilities: { userConfigSync: value } }));
    await assert.rejects(
      performHandshake(invalid.stream, "invalid-sync", 1000),
      /Invalid tcode-hello:.*userConfigSync/u,
    );
  }
  for (const supported of [true, false]) {
    const capabilities = supported ? { userConfigSync: true } : { managedWorktrees: true };
    const connection = await connectRemote(createConnectBackend(createHello({ capabilities })), {
      skipDeploy: true,
      clientId: "config-sync",
      identityTarget: { kind: "wsl", distro: "Debian" },
    });
    try {
      assert.equal(Boolean(connection.services.userConfigSyncService), supported);
      assert.equal(connection.services.deviceSyncStateService, undefined);
    } finally {
      connection.dispose();
    }
  }
});

test("connectRemote 按 hello 能力决定是否创建 worktree 与 inventory 代理，旧 Host 明确降级", async () => {
  const sshTarget: RemoteTarget = {
    kind: "ssh",
    host: "dev.example",
    username: "coder",
    port: 22,
  };
  const newConnection = await connectRemote(
    createConnectBackend(
      createHello({
        capabilities: { managedWorktrees: true },
      }),
    ),
    {
      skipDeploy: true,
      clientId: "client-new",
      identityTarget: sshTarget,
    },
  );
  try {
    assert.equal(newConnection.capabilities.managedWorktrees, true);
    assert.ok(newConnection.services.managedWorktreeService);
    assert.ok(newConnection.services.managedWorktreeInventoryService);
  } finally {
    newConnection.dispose();
  }

  const oldConnection = await connectRemote(createConnectBackend(createHello()), {
    skipDeploy: true,
    clientId: "client-old",
    identityTarget: sshTarget,
  });
  try {
    assert.equal(oldConnection.capabilities.managedWorktrees, false);
    assert.equal(oldConnection.services.managedWorktreeService, undefined);
    assert.equal(oldConnection.services.managedWorktreeInventoryService, undefined);
  } finally {
    oldConnection.dispose();
  }
});

test("本地 HTTP server-info 声明 managedWorktrees 能力", async () => {
  const server = createHttpServer(new ServiceCollection(), 0, { host: "127.0.0.1" });
  try {
    if (!server.listening) {
      await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    }
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/server-info`);
    assert.equal(response.status, 200);
    const parsed = serverRemoteInfoSchema.parse(await response.json());
    assert.equal(parsed.capabilities.managedWorktrees, true);
  } finally {
    await closeHttpServerAndWait(server);
  }
});
