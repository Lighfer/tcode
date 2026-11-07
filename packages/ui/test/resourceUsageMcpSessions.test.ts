import assert from "node:assert/strict";
import test from "node:test";
import type { ResourceUsageProcess } from "@tcode/shared";
import { summarizeMcpSessionUsage } from "../src/resource-manager/resourceUsageView.js";

const MB = 1024 * 1024;

function mcpProcess(
  pid: number,
  memoryMb: number,
  mcpSessionIds: string[] | undefined,
  overrides: Partial<ResourceUsageProcess> = {},
): ResourceUsageProcess {
  return {
    pid,
    name: `mcp-${pid}`,
    category: "community-plugin",
    groupKey: "plugin:demo",
    groupLabel: "demo",
    cpuPercent: 0,
    memoryBytes: memoryMb * MB,
    sampled: true,
    ...(mcpSessionIds ? { mcpSessionIds } : {}),
    ...overrides,
  };
}

test("按持有会话汇总 MCP 进程数与内存，内存大的会话排在前面", () => {
  const summary = summarizeMcpSessionUsage([
    mcpProcess(1, 100, ["session-a"]),
    mcpProcess(2, 50, ["session-a"]),
    mcpProcess(3, 300, ["session-b"]),
  ]);

  assert.ok(summary);
  assert.equal(summary.totalProcessCount, 3);
  assert.equal(summary.totalMemoryBytes, 450 * MB);
  assert.equal(summary.sessionCount, 2);
  assert.deepEqual(summary.rows, [
    { kind: "session", sessionId: "session-b", processCount: 1, memoryBytes: 300 * MB },
    { kind: "session", sessionId: "session-a", processCount: 2, memoryBytes: 150 * MB },
  ]);
});

test("被多个会话共享的进程单列为共享，不重复计入任何一个会话", () => {
  const summary = summarizeMcpSessionUsage([
    mcpProcess(1, 100, ["session-a"]),
    mcpProcess(2, 200, ["session-a", "session-b"]),
  ]);

  assert.ok(summary);
  assert.equal(summary.sessionCount, 2);
  assert.deepEqual(summary.rows, [
    { kind: "session", sessionId: "session-a", processCount: 1, memoryBytes: 100 * MB },
    { kind: "shared", sessionCount: 2, processCount: 1, memoryBytes: 200 * MB },
  ]);
});

test("没有会话持有的进程单列为无会话持有，排在最后", () => {
  const summary = summarizeMcpSessionUsage([
    mcpProcess(1, 10, []),
    mcpProcess(2, 20, ["session-a"]),
  ]);

  assert.ok(summary);
  assert.equal(summary.sessionCount, 1);
  assert.deepEqual(
    summary.rows.map((row) => row.kind),
    ["session", "unowned"],
  );
  assert.deepEqual(summary.rows[1], { kind: "unowned", processCount: 1, memoryBytes: 10 * MB });
});

test("没有任何进程回报会话归属时返回 null，不显示会话占用", () => {
  assert.equal(summarizeMcpSessionUsage([]), null);
  assert.equal(
    summarizeMcpSessionUsage([
      mcpProcess(1, 100, undefined),
      mcpProcess(2, 50, undefined, { category: "base", groupKey: "cli", groupLabel: "cli" }),
    ]),
    null,
  );
});

test("未回报会话归属的进程不混入汇总", () => {
  const summary = summarizeMcpSessionUsage([
    mcpProcess(1, 100, ["session-a"]),
    mcpProcess(2, 999, undefined),
  ]);

  assert.ok(summary);
  assert.equal(summary.totalProcessCount, 1);
  assert.equal(summary.totalMemoryBytes, 100 * MB);
});

test("内存相同时按会话标识升序，输出顺序稳定", () => {
  const summary = summarizeMcpSessionUsage([
    mcpProcess(1, 100, ["session-b"]),
    mcpProcess(2, 100, ["session-a"]),
  ]);

  assert.deepEqual(
    summary?.rows.map((row) => (row.kind === "session" ? row.sessionId : row.kind)),
    ["session-a", "session-b"],
  );
});
