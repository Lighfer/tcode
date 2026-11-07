import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpServerConfig } from "@tcode/contracts";
import { createMcpAdapter, createMcpAdapterConnectionPool } from "./index.js";

// 最小的 legacy 协议 stdio MCP 服务：启动后先等待指定毫秒数才开始读取 stdin，模拟冷启动很慢的插件
// （Video2code 的视频服务约需 60 秒）。握手请求在管道里排队，服务开始读取后才应答。
const SLOW_START_SERVER_SCRIPT = [
  "const delayMs = Number(process.argv[1]);",
  "function reply(id, result) {",
  '  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");',
  "}",
  "setTimeout(() => {",
  '  let buffer = "";',
  '  process.stdin.setEncoding("utf8");',
  '  process.stdin.on("data", (chunk) => {',
  "    buffer += chunk;",
  "    let index;",
  '    while ((index = buffer.indexOf("\\n")) >= 0) {',
  "      const line = buffer.slice(0, index).trim();",
  "      buffer = buffer.slice(index + 1);",
  "      if (!line) continue;",
  "      const message = JSON.parse(line);",
  '      if (message.method === "initialize") {',
  "        reply(message.id, {",
  "          protocolVersion: message.params.protocolVersion,",
  "          capabilities: { tools: {} },",
  '          serverInfo: { name: "slow-start-fixture", version: "1.0.0" },',
  "        });",
  '      } else if (message.method === "tools/list") {',
  "        reply(message.id, {",
  "          tools: [",
  '            { name: "late_tool", description: "迟到登记的工具", inputSchema: { type: "object", properties: {} } },',
  "          ],",
  "        });",
  "      }",
  "    }",
  "  });",
  "}, delayMs);",
].join("\n");

function slowStartConfig(delayMs: number): McpServerConfig {
  return {
    type: "stdio",
    command: process.execPath,
    args: ["-e", SLOW_START_SERVER_SCRIPT, String(delayMs)],
    protocolVersion: "legacy",
    timeoutMs: 30_000,
  };
}

async function waitUntil(predicate: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return predicate();
}

function revisionOf(port: ReturnType<typeof createMcpAdapter>): number {
  const revision = port.toolListRevision?.();
  assert.notEqual(revision, undefined, "端口必须提供工具表版本");
  return revision as number;
}

test("超出调用方等待预算的迟到连接成功后，版本推进且工具可见", async (t) => {
  const adapter = createMcpAdapter({ env: process.env });
  t.after(async () => {
    await adapter.close();
  });

  // 调用方只愿意等 200ms（会话启动实际是 15 秒），服务要 1500ms 才开始应答。
  const status = await adapter.connectServer("late-server", slowStartConfig(1500), {
    oauthAuthorizationTimeoutMs: 200,
  });

  assert.equal(status.status, "connecting", "调用方等待预算到点时服务器还没连上");
  const revisionAtBudget = revisionOf(adapter);
  assert.deepEqual(await adapter.listTools(), [], "连上之前工具表为空");

  const connected = await waitUntil(
    async () => (await adapter.status())["late-server"]?.status === "connected",
    20_000,
  );

  assert.ok(connected, "后台连接应在预算结束之后成功");
  assert.ok(
    revisionOf(adapter) > revisionAtBudget,
    "迟到连接成功后版本应推进，否则运行时永远不会登记该服务器的工具",
  );
  assert.deepEqual(
    (await adapter.listTools()).map((tool) => tool.toolName),
    ["late_tool"],
  );
});

test("会话租约按启动路径只等待短预算，迟到连接成功后租约版本变大且工具可见", async (t) => {
  const pool = createMcpAdapterConnectionPool({ env: process.env });
  const lease = pool.acquireLease({ sessionId: "late-connection-session" });
  t.after(async () => {
    await lease.close();
    await pool.close();
  });

  // 与会话启动一致：connectConfiguredServers 带着调用方等待预算，到点后带着“连接中”状态返回。
  const snapshot = await lease.connectConfiguredServers(
    { "late-server": slowStartConfig(1500) },
    { oauthAuthorizationTimeoutMs: 200, workingDirectory: process.cwd() },
  );

  assert.equal(snapshot.statuses["late-server"]?.status, "connecting");
  assert.deepEqual(snapshot.tools, [], "启动快照里还没有迟到服务器的工具");
  const revisionAtStartup = revisionOf(lease);
  assert.equal(revisionOf(lease), revisionAtStartup, "没有变化时重复读取版本保持稳定");

  const connected = await waitUntil(
    async () => (await lease.status())["late-server"]?.status === "connected",
    20_000,
  );

  assert.ok(connected, "后台连接应在启动等待结束之后成功");
  assert.ok(
    revisionOf(lease) > revisionAtStartup,
    "迟到连接成功后租约版本应变大，运行时才会在下一次模型请求前登记工具",
  );
  assert.deepEqual(
    (await lease.listTools()).map((tool) => tool.toolName),
    ["late_tool"],
  );
});

test("重新连接成功会推进版本", async (t) => {
  const adapter = createMcpAdapter({ env: process.env });
  t.after(async () => {
    await adapter.close();
  });

  assert.equal((await adapter.connectServer("again", slowStartConfig(0))).status, "connected");
  const first = revisionOf(adapter);

  assert.equal((await adapter.connectServer("again", slowStartConfig(0))).status, "connected");

  assert.ok(revisionOf(adapter) > first, "重新连接成功后版本应推进");
});

test("连接失败不推进版本", async (t) => {
  const adapter = createMcpAdapter({ env: process.env });
  t.after(async () => {
    await adapter.close();
  });
  const before = revisionOf(adapter);

  const status = await adapter.connectServer("missing-command", {
    type: "stdio",
    command: "tcode-nonexistent-command-for-version-test",
    timeoutMs: 10_000,
  });

  assert.notEqual(status.status, "connected");
  assert.equal(revisionOf(adapter), before, "连接失败时工具表没有变化，版本不应推进");
});
