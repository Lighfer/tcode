import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpPort, McpServerConfig, McpCallToolRequest } from "@tcode/contracts";
import { createMcpConnectionPool } from "./pool.js";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fixture() {
  const closed: string[] = [];
  const calls: string[] = [];
  let finish: (() => void) | undefined;
  const running = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const pool = createMcpConnectionPool({
    createAdapter: ({ serverName }) =>
      ({
        close: async () => {
          closed.push(serverName);
        },
        connectServer: async () => ({ status: "connected" }),
        status: async () => ({}),
        listTools: async () => [],
        callTool: async (request: McpCallToolRequest) => {
          assert.equal(request.toolName, "js");
          calls.push(request.toolName);
          await running;
          return { content: [] };
        },
      }) as unknown as McpPort,
  });
  const config: McpServerConfig = { type: "stdio", command: "fixture", isolation: "workspace" };
  return { pool, closed, calls, config, finish: () => finish!() };
}

test("包维护先拒绝活跃共享宿主调用，不关闭任何连接", async () => {
  const f = fixture();
  const lease = f.pool.acquireLease();
  await lease.connectServer("node_repl", f.config, { workingDirectory: "C:/fixture" });
  const call = lease.callTool({ serverName: "node_repl", toolName: "js", arguments: {} });
  await assert.rejects(f.pool.setServerMaintenance("node_repl", true), /正在执行/);
  assert.deepEqual(f.closed, []);
  f.finish();
  await call;
  assert.deepEqual(f.calls, ["js"]);
  await f.pool.close();
});

test("暂停关闭共享宿主并拒绝新连接，恢复后既有 lease 可重新装配", async () => {
  const f = fixture();
  const first = f.pool.acquireLease(),
    second = f.pool.acquireLease();
  await first.connectServer("node_repl", f.config, { workingDirectory: "C:/fixture" });
  await second.connectServer("node_repl", f.config, { workingDirectory: "C:/fixture" });
  await first.connectServer("other", f.config, { workingDirectory: "C:/fixture" });
  assert.equal(await f.pool.setServerMaintenance("node_repl", true), 1);
  assert.deepEqual(f.closed, ["node_repl"]);
  await assert.rejects(first.connectServer("node_repl", f.config), /维护/);
  await assert.rejects(
    second.callTool({ serverName: "node_repl", toolName: "js", arguments: {} }),
    /维护/,
  );
  await f.pool.setServerMaintenance("node_repl", false);
  await first.connectServer("node_repl", f.config, { workingDirectory: "C:/fixture" });
  assert.equal(f.pool.stats().activeConnections, 2);
  await f.pool.close();
});

test("维护恢复后首次调用自动恢复既有租约，不要求显式重新连接", async () => {
  const f = fixture();
  const lease = f.pool.acquireLease();
  await lease.connectServer("node_repl", f.config, { workingDirectory: "C:/fixture" });
  await f.pool.setServerMaintenance("node_repl", true);
  await f.pool.setServerMaintenance("node_repl", false);
  f.finish();
  await lease.callTool({ serverName: "node_repl", toolName: "js", arguments: {} });
  assert.equal(f.pool.stats().activeConnections, 1);
  assert.deepEqual(f.calls, ["js"]);
  await f.pool.close();
});

test("维护后按原租约作用域刷新配置并使用新插件目录", async () => {
  let root = "C:/plugins/0.6.4";
  const loaded: string[] = [];
  const pool = createMcpConnectionPool({
    createAdapter: ({ config }) => {
      loaded.push(config.type === "stdio" ? config.env!.PLUGIN_ROOT! : "");
      return {
        close: async () => {},
        connectServer: async () => ({ status: "connected" }),
        callTool: async (request: McpCallToolRequest) => {
          assert.equal(request.toolName, "js");
          return { content: [] };
        },
      } as unknown as McpPort;
    },
  });
  const lease = pool.acquireLease({
    resolveServerConfig: async ({ config, connectOptions }) => {
      assert.equal(connectOptions.workspaceIdentity, "fixture-identity");
      return { ...config, env: { PLUGIN_ROOT: root } } as McpServerConfig;
    },
  });
  await lease.connectServer(
    "node_repl",
    { type: "stdio", command: "fixture", env: { PLUGIN_ROOT: root } },
    { workingDirectory: "C:/fixture", workspaceIdentity: "fixture-identity" },
  );
  await pool.setServerMaintenance("node_repl", true);
  root = "C:/plugins/0.6.5";
  await pool.setServerMaintenance("node_repl", false);
  await lease.callTool({ serverName: "node_repl", toolName: "js", arguments: {} });
  assert.deepEqual(loaded, ["C:/plugins/0.6.4", "C:/plugins/0.6.5"]);
  await pool.close();
});

test("并发调用只恢复一次租约，配置解析期间再次维护会拒绝旧结果", async () => {
  const gate = deferred();
  const started = deferred();
  let refreshCount = 0;
  let connectCount = 0;
  const pool = createMcpConnectionPool({
    createAdapter: () =>
      ({
        close: async () => {},
        connectServer: async () => {
          connectCount++;
          return { status: "connected" };
        },
        callTool: async () => ({ content: [] }),
      }) as unknown as McpPort,
  });
  const config: McpServerConfig = { type: "stdio", command: "fixture" };
  const lease = pool.acquireLease({
    resolveServerConfig: async () => {
      refreshCount++;
      started.resolve();
      await gate.promise;
      return config;
    },
  });
  await lease.connectServer("node_repl", config);
  await pool.setServerMaintenance("node_repl", true);
  await pool.setServerMaintenance("node_repl", false);
  const request = { serverName: "node_repl", toolName: "js", arguments: {} };
  const first = lease.callTool(request),
    second = lease.callTool(request);
  const rejected = Promise.all([
    assert.rejects(first, /维护状态已变更/),
    assert.rejects(second, /维护状态已变更/),
  ]);
  await started.promise;
  await pool.setServerMaintenance("node_repl", true);
  await pool.setServerMaintenance("node_repl", false);
  gate.resolve();
  await rejected;
  assert.equal(refreshCount, 1);
  assert.equal(connectCount, 1);
  await lease.callTool(request);
  assert.equal(refreshCount, 2);
  assert.equal(connectCount, 2);
  await pool.close();
});

test("租约关闭后不能由未完成的配置解析恢复连接", async () => {
  const gate = deferred();
  const started = deferred();
  const f = fixture();
  const lease = f.pool.acquireLease({
    resolveServerConfig: async ({ config }) => {
      started.resolve();
      await gate.promise;
      return config;
    },
  });
  await lease.connectServer("node_repl", f.config);
  await f.pool.setServerMaintenance("node_repl", true);
  await f.pool.setServerMaintenance("node_repl", false);
  const call = lease.callTool({ serverName: "node_repl", toolName: "js", arguments: {} });
  const rejected = assert.rejects(call, /维护状态已变更/);
  await started.promise;
  await lease.close();
  gate.resolve();
  await rejected;
  assert.equal(f.pool.stats().activeConnections, 0);
  assert.deepEqual(f.calls, []);
  await f.pool.close();
});
