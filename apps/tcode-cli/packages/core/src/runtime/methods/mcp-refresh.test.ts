import assert from "node:assert/strict";
import test from "node:test";
import type { McpPort, McpToolDescriptor, TraceContext } from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import { refreshMcpToolsIfChanged } from "./mcp.js";

function descriptor(serverName: string, toolName: string): McpToolDescriptor {
  return {
    serverName,
    toolName,
    name: `mcp__${serverName}__${toolName}`,
    description: `${serverName} 的 ${toolName}`,
    inputSchema: { type: "object", properties: {} },
  } as McpToolDescriptor;
}

interface LogRecord {
  level: "info" | "warn";
  message: string;
  context: Record<string, unknown>;
}

/** 只提供 refreshMcpToolsIfChanged 用到的字段；端口的版本与工具表由用例随时改写。 */
function createFixture() {
  const portState = {
    revision: 1 as number | undefined,
    tools: [descriptor("alpha", "first")],
    listToolsCalls: 0,
    listToolsError: undefined as Error | undefined,
  };
  const port = {
    toolListRevision: () => portState.revision,
    listTools: async () => {
      portState.listToolsCalls += 1;
      if (portState.listToolsError) throw portState.listToolsError;
      return portState.tools;
    },
  } as unknown as McpPort;

  const registered = new Set<string>();
  const logs: LogRecord[] = [];
  let toolCacheInvalidations = 0;
  const runtime = {
    mcpPort: port,
    mcpToolsRegistered: true,
    mcpToolListRevision: undefined as number | undefined,
    mcpToolsSignature: undefined as string | undefined,
    registeredMcpToolNames: undefined as string[] | undefined,
    registry: {
      register: (entry: { metadata: { name: string } }) => registered.add(entry.metadata.name),
      unregister: (name: string) => registered.delete(name),
    },
    config: { mcp: { servers: {} } },
    logger: {
      info: (message: string, context: Record<string, unknown> = {}) =>
        logs.push({ level: "info", message, context }),
      warn: (message: string, context: Record<string, unknown> = {}) =>
        logs.push({ level: "warn", message, context }),
    },
    invalidateToolCache: () => {
      toolCacheInvalidations += 1;
    },
  };
  const traceContext = {
    traceId: "trace-fixture",
    queryId: "query-fixture",
    spanId: "span-fixture",
    sessionId: "session-fixture",
    turnId: "turn-fixture",
  } as TraceContext;

  return {
    portState,
    registered,
    logs,
    toolCacheInvalidations: () => toolCacheInvalidations,
    refresh: () =>
      refreshMcpToolsIfChanged.call(runtime as unknown as AgentRuntimeInternal, traceContext),
    runtime,
  };
}

test("首次刷新登记启动快照里已有的工具", async () => {
  const fixture = createFixture();

  await fixture.refresh();

  assert.deepEqual([...fixture.registered].sort(), ["mcp__alpha__first"]);
  assert.equal(fixture.runtime.mcpToolListRevision, 1);
});

test("版本没有变化时不重新读取工具表", async () => {
  const fixture = createFixture();
  await fixture.refresh();
  const callsAfterFirstRefresh = fixture.portState.listToolsCalls;

  await fixture.refresh();
  await fixture.refresh();

  assert.equal(fixture.portState.listToolsCalls, callsAfterFirstRefresh);
});

test("迟到连接的服务器在版本变化后的下一次刷新登记工具，并失效工具缓存", async () => {
  const fixture = createFixture();
  await fixture.refresh();
  const invalidationsBefore = fixture.toolCacheInvalidations();

  // 启动等待预算过后，第二个服务器才连上：适配器推进版本，工具表里多出它的工具。
  fixture.portState.tools = [descriptor("alpha", "first"), descriptor("beta", "late")];
  fixture.portState.revision = 2;
  await fixture.refresh();

  assert.deepEqual([...fixture.registered].sort(), ["mcp__alpha__first", "mcp__beta__late"]);
  assert.equal(fixture.toolCacheInvalidations(), invalidationsBefore + 1);
  assert.equal(fixture.runtime.mcpToolListRevision, 2);
});

test("服务器被释放后版本推进，已登记的旧工具随之注销", async () => {
  const fixture = createFixture();
  fixture.portState.tools = [descriptor("alpha", "first"), descriptor("beta", "second")];
  await fixture.refresh();
  assert.deepEqual([...fixture.registered].sort(), ["mcp__alpha__first", "mcp__beta__second"]);

  fixture.portState.tools = [descriptor("alpha", "first")];
  fixture.portState.revision = 2;
  await fixture.refresh();

  assert.deepEqual([...fixture.registered].sort(), ["mcp__alpha__first"]);
});

test("版本变化但工具签名相同时不重复登记，也不失效工具缓存", async () => {
  const fixture = createFixture();
  await fixture.refresh();
  const invalidationsBefore = fixture.toolCacheInvalidations();

  // 例如已有服务器断线后重连成功：版本推进，工具没变。
  fixture.portState.revision = 2;
  await fixture.refresh();

  assert.equal(fixture.toolCacheInvalidations(), invalidationsBefore);
  assert.equal(fixture.runtime.mcpToolListRevision, 2);
});

test("读取工具表失败时记录警告并保留旧基准版本，下一次刷新继续尝试", async () => {
  const fixture = createFixture();
  await fixture.refresh();

  fixture.portState.revision = 2;
  fixture.portState.tools = [descriptor("alpha", "first"), descriptor("beta", "late")];
  fixture.portState.listToolsError = new Error("listTools 读取超时 server=beta");
  await fixture.refresh();

  const warning = fixture.logs.find((log) => log.level === "warn");
  assert.ok(warning, "读取失败必须留下警告，否则迟到的工具缺失无从排查");
  assert.match(String(warning.context.error), /listTools 读取超时 server=beta/);
  assert.equal(warning.context.event, "mcp.tools.reregister_failed");
  assert.equal(fixture.runtime.mcpToolListRevision, 1, "失败时不能把基准推进到未处理的新版本");
  assert.deepEqual([...fixture.registered].sort(), ["mcp__alpha__first"]);

  fixture.portState.listToolsError = undefined;
  await fixture.refresh();

  assert.deepEqual([...fixture.registered].sort(), ["mcp__alpha__first", "mcp__beta__late"]);
  assert.equal(fixture.runtime.mcpToolListRevision, 2);
});

test("端口不提供版本时永远不刷新", async () => {
  const fixture = createFixture();
  fixture.portState.revision = undefined;

  await fixture.refresh();

  assert.equal(fixture.portState.listToolsCalls, 0);
  assert.deepEqual([...fixture.registered], []);
});
