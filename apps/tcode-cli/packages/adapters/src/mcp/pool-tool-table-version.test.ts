import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpPort, McpServerConfig } from "@tcode/contracts";
import { createMcpConnectionPool } from "./pool.js";
import { nextToolTableVersion } from "./tool-table-version.js";

const config: McpServerConfig = { type: "stdio", command: "fixture", isolation: "workspace" };
const connectOptions = { workingDirectory: "C:/fixture-workspace" };

interface FakeAdapterState {
  /** 与真实适配器一致：创建、连接成功、收到通知时各取一个新的进程内版本戳。 */
  stamp: number;
  connects: number;
  bump(): void;
}

function createFixture() {
  const adapters: FakeAdapterState[] = [];
  const pool = createMcpConnectionPool({
    idleGraceMs: 0,
    createAdapter: () => {
      const state: FakeAdapterState = {
        stamp: nextToolTableVersion(),
        connects: 0,
        bump: () => {
          state.stamp = nextToolTableVersion();
        },
      };
      adapters.push(state);
      return {
        close: async () => {},
        connectServer: async () => {
          state.connects += 1;
          state.bump();
          return { status: "connected" };
        },
        callTool: async () => ({ content: [] }),
        listTools: async () => [],
        status: async () => ({}),
        toolListRevision: () => state.stamp,
      } as unknown as McpPort;
    },
  });

  return { adapters, pool };
}

function revisionOf(port: McpPort): number {
  const revision = port.toolListRevision?.();
  assert.notEqual(revision, undefined, "连接池租约必须提供工具表版本");
  return revision as number;
}

test("连接成功后没有变化时，重复读取版本保持稳定", async () => {
  const { pool } = createFixture();
  const lease = pool.acquireLease();
  await lease.connectServer("alpha", config, connectOptions);

  const first = revisionOf(lease);

  assert.equal(revisionOf(lease), first);
  assert.equal(revisionOf(lease), first);
  await pool.close();
});

test("超出等待预算的迟到连接成功后，租约版本变大", async () => {
  const { adapters, pool } = createFixture();
  const lease = pool.acquireLease();
  await lease.connectServer("alpha", config, connectOptions);
  const beforeLateConnection = revisionOf(lease);

  // 适配器在后台连接成功时会推进自己的版本，模拟启动等待预算过后才连上的服务器。
  adapters[0]?.bump();

  assert.ok(
    revisionOf(lease) > beforeLateConnection,
    "迟到连接成功后租约版本应变大，运行时才会重新读取工具表",
  );
  await pool.close();
});

test("租约新增服务器后版本变大", async () => {
  const { pool } = createFixture();
  const lease = pool.acquireLease();
  await lease.connectServer("alpha", config, connectOptions);
  const before = revisionOf(lease);

  await lease.connectServer("beta", config, connectOptions);

  assert.ok(revisionOf(lease) > before, "新增服务器后租约版本应变大");
  await pool.close();
});

test("租约释放服务器后版本变大", async () => {
  const { pool } = createFixture();
  const lease = pool.acquireLease();
  await lease.connectServer("alpha", config, connectOptions);
  await lease.connectServer("beta", config, connectOptions);
  const before = revisionOf(lease);

  await lease.disconnectServer("beta");

  assert.ok(revisionOf(lease) > before, "释放服务器后租约版本应变大");
  await pool.close();
});

test("服务器配置变化换了连接键后版本变大", async () => {
  const { pool } = createFixture();
  const lease = pool.acquireLease();
  await lease.connectServer("alpha", config, connectOptions);
  const before = revisionOf(lease);

  await lease.connectServer("alpha", { ...config, args: ["--changed"] }, connectOptions);

  assert.ok(revisionOf(lease) > before, "换连接键后租约版本应变大");
  await pool.close();
});

test("共享连接被维护关闭而租约保留连接键时，版本既不下降也不推进", async () => {
  const { pool } = createFixture();
  const lease = pool.acquireLease();
  await lease.connectServer("alpha", config, connectOptions);
  const before = revisionOf(lease);

  await pool.setServerMaintenance("alpha", true);

  assert.equal(revisionOf(lease), before, "连接被回收不应让运行时误以为工具表变了");
  await pool.close();
});

test("维护恢复后首次调用重新创建连接，租约版本变大", async () => {
  const { adapters, pool } = createFixture();
  const lease = pool.acquireLease();
  await lease.connectServer("alpha", config, connectOptions);
  const before = revisionOf(lease);
  await pool.setServerMaintenance("alpha", true);
  await pool.setServerMaintenance("alpha", false);

  await lease.callTool({ serverName: "alpha", toolName: "tool", arguments: {} });

  assert.equal(adapters.length, 2, "恢复应创建新的适配器");
  assert.ok(revisionOf(lease) > before, "新适配器的创建与连接成功应推进租约版本");
  await pool.close();
});

test("共享同一连接的两个租约互不影响，但都能看到该连接的迟到成功", async () => {
  const { adapters, pool } = createFixture();
  const first = pool.acquireLease();
  const second = pool.acquireLease();
  await first.connectServer("alpha", config, connectOptions);
  await second.connectServer("alpha", config, connectOptions);
  assert.equal(adapters.length, 1, "同 workspace 的同名服务器应共享一个连接");
  const firstBefore = revisionOf(first);
  const secondBefore = revisionOf(second);

  await first.connectServer("beta", config, connectOptions);
  assert.ok(revisionOf(first) > firstBefore, "第一个租约新增服务器后版本应变大");
  assert.equal(revisionOf(second), secondBefore, "第二个租约的服务器集合没变，版本不应变化");

  const secondMid = revisionOf(second);
  adapters[0]?.bump();
  assert.ok(revisionOf(first) > firstBefore);
  assert.ok(revisionOf(second) > secondMid, "共享连接的迟到成功应让两个租约都看到版本变大");
  await pool.close();
});

test("没有实现版本的适配器按不变处理，不影响租约稳定读取", async () => {
  const pool = createMcpConnectionPool({
    idleGraceMs: 0,
    createAdapter: () =>
      ({
        close: async () => {},
        connectServer: async () => ({ status: "connected" }),
        listTools: async () => [],
        status: async () => ({}),
      }) as unknown as McpPort,
  });
  const lease = pool.acquireLease();
  await lease.connectServer("alpha", config, connectOptions);

  const first = revisionOf(lease);

  assert.equal(revisionOf(lease), first);
  await pool.close();
});
