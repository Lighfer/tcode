import assert from "node:assert/strict";
import test from "node:test";
import type { TCodeMcpServer, TCodeMcpServerStatusSnapshot } from "@tcode/shared";
import { mergeMcpServerStatusSnapshots } from "../src/store/mcpStoreStatusList.js";

function createServer(overrides: Partial<TCodeMcpServer> = {}): TCodeMcpServer {
  return {
    id: "docs",
    name: "docs",
    config: { command: "node", args: ["server.js"] },
    enabled: true,
    source: "tcodeagentmcp",
    scope: "user",
    ...overrides,
  };
}

function createSnapshot(
  overrides: Partial<TCodeMcpServerStatusSnapshot> = {},
): TCodeMcpServerStatusSnapshot {
  return {
    status: "connected",
    transport: "stdio",
    toolCount: 4,
    updatedAt: "2026-11-07T00:00:00.000Z",
    ...overrides,
  };
}

test("运行时快照里的工具定义体量合并到用户服务器", () => {
  const [merged] = mergeMcpServerStatusSnapshots([createServer()], {
    docs: createSnapshot({ toolDefinitionTokens: 1_500 }),
  });

  assert.equal(merged?.toolCount, 4);
  assert.equal(merged?.toolDefinitionTokens, 1_500);
});

test("新快照没有体量字段时清除旧值，不沿用过期的估算", () => {
  const [merged] = mergeMcpServerStatusSnapshots([createServer({ toolDefinitionTokens: 1_500 })], {
    docs: createSnapshot(),
  });

  assert.equal(merged?.toolDefinitionTokens, undefined);
});

test("mcp/list 缺少该服务器且仍在连接中时，体量与工具数一并清除", () => {
  const [merged] = mergeMcpServerStatusSnapshots(
    [createServer({ status: "connecting", toolCount: 4, toolDefinitionTokens: 1_500 })],
    {},
  );

  assert.equal(merged?.status, "error");
  assert.equal(merged?.toolCount, undefined);
  assert.equal(merged?.toolDefinitionTokens, undefined);
});
