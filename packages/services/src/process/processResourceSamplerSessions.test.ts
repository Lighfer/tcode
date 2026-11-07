import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attributeHostProcessTree,
  type HostResourceUsageAgent,
  type ProcessResourceSample,
} from "./processResourceSampler.js";

function sample(pid: number, ppid: number, rssKb: number): ProcessResourceSample {
  return { pid, ppid, rssKb, cpuPercent: 0, command: `proc-${pid}` };
}

function buildSamples(): Map<number, ProcessResourceSample> {
  return new Map([
    [10, sample(10, 1, 1_000)],
    [20, sample(20, 10, 2_000)],
    [30, sample(30, 20, 3_000)],
    [31, sample(31, 30, 4_000)],
    [40, sample(40, 20, 5_000)],
  ]);
}

function agentWith(children: HostResourceUsageAgent["children"]): HostResourceUsageAgent {
  return { pid: 20, provider: "tcode", workspacePath: "C:/work/demo", children };
}

test("MCP 根进程及其后代进程都带上持有会话，Agent 自身没有会话字段", () => {
  const rows = attributeHostProcessTree({
    samples: buildSamples(),
    hostPid: 10,
    agents: [
      agentWith([
        {
          pid: 30,
          serverName: "plugin:demo:search",
          mcpSource: "plugin",
          pluginName: "demo",
          sessionIds: ["session-a", "session-b"],
        },
      ]),
    ],
  });

  const byPid = new Map(rows.map((row) => [row.pid, row]));

  assert.deepEqual(byPid.get(30)?.mcpSessionIds, ["session-a", "session-b"]);
  assert.deepEqual(byPid.get(31)?.mcpSessionIds, ["session-a", "session-b"]);
  assert.equal(byPid.get(20)?.mcpSessionIds, undefined);
  assert.equal(byPid.get(40)?.mcpSessionIds, undefined);
});

test("已知没有会话持有的 MCP 进程带空数组，用于和旧版 CLI 未回报区分", () => {
  const rows = attributeHostProcessTree({
    samples: buildSamples(),
    hostPid: 10,
    agents: [
      agentWith([{ pid: 30, serverName: "custom-tool", mcpSource: "custom", sessionIds: [] }]),
    ],
  });

  const byPid = new Map(rows.map((row) => [row.pid, row]));

  assert.deepEqual(byPid.get(30)?.mcpSessionIds, []);
});

test("旧版 CLI 没有回报会话时不带会话字段", () => {
  const rows = attributeHostProcessTree({
    samples: buildSamples(),
    hostPid: 10,
    agents: [agentWith([{ pid: 30, serverName: "custom-tool", mcpSource: "custom" }])],
  });

  const byPid = new Map(rows.map((row) => [row.pid, row]));

  assert.equal("mcpSessionIds" in (byPid.get(30) ?? {}), false);
});
