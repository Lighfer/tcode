import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TCodeAgentProcessManager } from "../src/tcode-agent/tcodeAgentProcessManager.js";
import type { TCodeProtocolClient } from "../src/tcode-agent/tcodeProtocolClient.js";
import type { WindowsRuntimeHost } from "../src/windows-runtime-host/contract.js";

function createFakeAgentScript(): string {
  return `
import readline from "node:readline";

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "test/exitNow") {
    process.exit(0);
  }
  if (typeof msg.id === "undefined") return;
  if (msg.method === "test/ping") {
    process.stdout.write(JSON.stringify({
      id: msg.id,
      result: { pid: process.pid },
    }) + "\\n");
    return;
  }
  if (msg.method === "test/hang") {
    return;
  }
  process.stdout.write(JSON.stringify({
    id: msg.id,
    error: { code: -32601, message: "Method not found: " + msg.method },
  }) + "\\n");
});
`;
}

async function createTempFixture() {
  const dir = await mkdtemp(join(tmpdir(), "tcode-pm-closing-test-"));
  const workspacePath = join(dir, "workspace");
  const agentScript = join(dir, "fake-agent.mjs");
  await mkdir(workspacePath, { recursive: true });
  await writeFile(agentScript, createFakeAgentScript(), "utf8");
  return {
    dir,
    workspacePath,
    agentScript,
    async cleanup() {
      await rm(dir, { recursive: true, force: true });
    },
  };
}

function createControllableWindowsRuntimeHost(
  onCloseAttempt?: (context: {
    spawnIndex: number;
    attempt: number;
    defaultClose: () => Promise<void>;
  }) => Promise<void>,
): {
  spawnCount: () => number;
  closeAttempts: (spawnIndex?: number) => number;
  spawner: NonNullable<
    ConstructorParameters<typeof TCodeAgentProcessManager>[0]
  >["spawnWindowsRuntimeHost"];
} {
  let spawnCounter = 0;
  let totalCloseAttempts = 0;
  const closeAttemptsBySpawn = new Map<number, number>();

  return {
    spawnCount: () => spawnCounter,
    closeAttempts: (spawnIndex) =>
      spawnIndex === undefined ? totalCloseAttempts : (closeAttemptsBySpawn.get(spawnIndex) ?? 0),
    spawner: async (options): Promise<WindowsRuntimeHost> => {
      spawnCounter += 1;
      const currentSpawnIndex = spawnCounter;
      const child = spawn(options.command, options.args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ["pipe", "pipe", "pipe"],
      });

      const defaultClose = async () => {
        const closed =
          child.exitCode !== null && child.stdout.destroyed && child.stderr.destroyed
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                const timer = setTimeout(resolve, 1_500);
                timer.unref();
                child.once("close", () => {
                  clearTimeout(timer);
                  resolve();
                });
              });
        child.stdin.destroy();
        if (!child.killed && child.exitCode === null) {
          child.kill();
        }
        await closed;
      };

      return {
        child,
        get runtimePid() {
          return child.pid;
        },
        async ready() {
          return child.pid ?? 20_000 + currentSpawnIndex;
        },
        async start() {
          return undefined;
        },
        async close() {
          totalCloseAttempts += 1;
          const attempt = (closeAttemptsBySpawn.get(currentSpawnIndex) ?? 0) + 1;
          closeAttemptsBySpawn.set(currentSpawnIndex, attempt);
          if (onCloseAttempt) {
            await onCloseAttempt({
              spawnIndex: currentSpawnIndex,
              attempt,
              defaultClose,
            });
            return;
          }
          await defaultClose();
        },
        onRootExit(listener) {
          child.once("exit", listener);
        },
      };
    },
  };
}

test("请求超时回收期间并发 getClient 必须等待旧进程清理完成后再拉起单个新进程", async () => {
  const fixture = await createTempFixture();
  const closeEntered = Promise.withResolvers<void>();
  const releaseClose = Promise.withResolvers<void>();

  const runtimeHost = createControllableWindowsRuntimeHost(async ({ spawnIndex, defaultClose }) => {
    if (spawnIndex === 1) {
      closeEntered.resolve();
      await releaseClose.promise;
    }
    await defaultClose();
  });

  const manager = new TCodeAgentProcessManager({
    spawnFallbackCwd: fixture.dir,
    commandResolver: (ctx) => ({
      command: process.execPath,
      args: [fixture.agentScript],
      cwd: ctx.workspacePath,
      supportsStorageStartup: false,
    }),
    spawnWindowsRuntimeHost: runtimeHost.spawner,
  });

  try {
    const client1 = await manager.getClient({ workspacePath: fixture.workspacePath });
    assert.equal(runtimeHost.spawnCount(), 1);
    const ping1 = (await client1.request("test/ping" as never)) as { pid: number };

    // 触发非白名单请求超时，进入后台回收屏障。
    await assert.rejects(
      client1.request("test/hang" as never, undefined, undefined, { timeoutMs: 40 }),
      /timed out/u,
    );
    await closeEntered.promise;

    assert.equal(manager.getExistingClient({ workspacePath: fixture.workspacePath }), undefined);

    let settledA = false;
    let settledB = false;
    const clientPromiseA = manager
      .getClient({ workspacePath: fixture.workspacePath })
      .then((client) => {
        settledA = true;
        return client;
      });
    const clientPromiseB = manager
      .getClient({ workspacePath: fixture.workspacePath })
      .then((client) => {
        settledB = true;
        return client;
      });

    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(settledA, false, "旧进程未完成回收前第一个并发 getClient 不应提前启动");
    assert.equal(settledB, false, "旧进程未完成回收前第二个并发 getClient 不应提前启动");
    assert.equal(runtimeHost.spawnCount(), 1, "旧进程回收未结束前不得派生重叠新进程");

    releaseClose.resolve();
    const [client2A, client2B] = await Promise.all([clientPromiseA, clientPromiseB]);
    assert.equal(client2A, client2B);
    assert.notEqual(client2A, client1);
    assert.equal(runtimeHost.spawnCount(), 2, "并发重连只应拉起一个新进程");

    const ping2 = (await client2A.request("test/ping" as never)) as { pid: number };
    assert.notEqual(ping2.pid, ping1.pid);
  } finally {
    releaseClose.resolve();
    await manager.disposeAllAndWait();
    await fixture.cleanup();
  }
});

test("协议断连回收期间 getClient 与 disposeWorkspace 共用同一关闭屏障且不重复清理", async () => {
  const fixture = await createTempFixture();
  const closeEntered = Promise.withResolvers<void>();
  const releaseClose = Promise.withResolvers<void>();

  const runtimeHost = createControllableWindowsRuntimeHost(async ({ spawnIndex, defaultClose }) => {
    if (spawnIndex === 1) {
      closeEntered.resolve();
      await releaseClose.promise;
    }
    await defaultClose();
  });

  const manager = new TCodeAgentProcessManager({
    spawnFallbackCwd: fixture.dir,
    commandResolver: (ctx) => ({
      command: process.execPath,
      args: [fixture.agentScript],
      cwd: ctx.workspacePath,
      supportsStorageStartup: false,
    }),
    spawnWindowsRuntimeHost: runtimeHost.spawner,
  });

  try {
    const client1 = await manager.getClient({ workspacePath: fixture.workspacePath });
    await client1.notify("test/exitNow" as never);
    await closeEntered.promise;

    assert.equal(manager.getExistingClient({ workspacePath: fixture.workspacePath }), undefined);

    let disposeSettled = false;
    const disposePromise = manager
      .disposeWorkspace({ workspacePath: fixture.workspacePath })
      .then(() => {
        disposeSettled = true;
      });
    let reconnectSettled = false;
    const reconnectPromise = manager
      .getClient({ workspacePath: fixture.workspacePath })
      .then((client) => {
        reconnectSettled = true;
        return client;
      });

    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(disposeSettled, false, "disposeWorkspace 应等待正在进行的断连清理");
    assert.equal(reconnectSettled, false, "断连清理未完成前 getClient 不应启动新进程");
    assert.equal(runtimeHost.closeAttempts(1), 1, "同一退出进程不应并发执行多次 close");
    assert.equal(runtimeHost.spawnCount(), 1);

    releaseClose.resolve();
    const [, client2] = await Promise.all([disposePromise, reconnectPromise]);
    assert.equal(runtimeHost.closeAttempts(1), 1);
    assert.ok(client2);
    assert.notEqual(client2, client1);
    assert.equal(runtimeHost.spawnCount(), 2);
  } finally {
    releaseClose.resolve();
    await manager.disposeAllAndWait();
    await fixture.cleanup();
  }
});

async function createFailingCleanupManagerFixture() {
  const fixture = await createTempFixture();
  let allowFirstProcessClose = false;
  const firstCleanupFailedTwice = Promise.withResolvers<void>();

  const runtimeHost = createControllableWindowsRuntimeHost(
    async ({ spawnIndex, attempt, defaultClose }) => {
      if (spawnIndex === 1 && !allowFirstProcessClose) {
        if (attempt >= 2) {
          firstCleanupFailedTwice.resolve();
        }
        throw new Error(`simulated cleanup failure #${attempt}`);
      }
      await defaultClose();
    },
  );

  const manager = new TCodeAgentProcessManager({
    spawnFallbackCwd: fixture.dir,
    commandResolver: (ctx) => ({
      command: process.execPath,
      args: [fixture.agentScript],
      cwd: ctx.workspacePath,
      supportsStorageStartup: false,
    }),
    spawnWindowsRuntimeHost: runtimeHost.spawner,
  });

  return {
    fixture,
    runtimeHost,
    manager,
    firstCleanupFailedTwice,
    allowClose() {
      allowFirstProcessClose = true;
    },
    async cleanup() {
      allowFirstProcessClose = true;
      await manager.disposeAllAndWait();
      await fixture.cleanup();
    },
  };
}

test("首次清理失败导致句柄滞留 ownedProcesses 时，下次 getClient 重新触发回收并成功后才启动新进程", async () => {
  const ctx = await createFailingCleanupManagerFixture();

  try {
    const client1 = await ctx.manager.getClient({ workspacePath: ctx.fixture.workspacePath });
    assert.equal(ctx.runtimeHost.spawnCount(), 1);
    await client1.request("test/ping" as never);

    // 首次超时触发 cleanupManagedProcessWithRetry（初次 + 重试均失败），旧句柄滞留 ownedProcesses。
    await assert.rejects(
      client1.request("test/hang" as never, undefined, undefined, { timeoutMs: 40 }),
      /timed out/u,
    );
    await ctx.firstCleanupFailedTwice.promise;
    // 等待外层 flight finally 清除 closingByWorkspaceKey 条目，验证后续重连仍靠 ownedProcesses 发现滞留进程。
    await new Promise((resolve) => setTimeout(resolve, 25));

    // 当恢复阶段清理再次失败时，getClient 必须拒绝且不得绕过屏障启动第二个进程。
    await assert.rejects(
      ctx.manager.getClient({ workspacePath: ctx.fixture.workspacePath }),
      /simulated cleanup failure/u,
    );
    assert.equal(ctx.runtimeHost.spawnCount(), 1, "滞留进程回收再次失败时不得启动重叠新进程");
    assert.equal(ctx.runtimeHost.closeAttempts(1), 4);

    // 恢复清理成功条件后，重连通过 recoverRetiredProcess 回收滞留进程，随后正常启动新进程。
    ctx.allowClose();
    const client2: TCodeProtocolClient = await ctx.manager.getClient({
      workspacePath: ctx.fixture.workspacePath,
    });
    assert.notEqual(client2, client1);
    assert.equal(ctx.runtimeHost.closeAttempts(1), 5);
    assert.equal(ctx.runtimeHost.spawnCount(), 2);
    const ping2 = (await client2.request("test/ping" as never)) as { pid: number };
    assert.equal(typeof ping2.pid, "number");
  } finally {
    await ctx.cleanup();
  }
});

test("首次清理失败导致句柄滞留 ownedProcesses 时，disposeWorkspace 同样能触发再次回收", async () => {
  const ctx = await createFailingCleanupManagerFixture();

  try {
    const client1 = await ctx.manager.getClient({ workspacePath: ctx.fixture.workspacePath });
    await client1.notify("test/exitNow" as never);
    await ctx.firstCleanupFailedTwice.promise;
    await new Promise((resolve) => setTimeout(resolve, 25));

    ctx.allowClose();
    await ctx.manager.disposeWorkspace({ workspacePath: ctx.fixture.workspacePath });
    assert.equal(ctx.runtimeHost.closeAttempts(1), 3, "disposeWorkspace 应重新发现并回收滞留进程");
    assert.equal(ctx.runtimeHost.spawnCount(), 1);
  } finally {
    await ctx.cleanup();
  }
});
