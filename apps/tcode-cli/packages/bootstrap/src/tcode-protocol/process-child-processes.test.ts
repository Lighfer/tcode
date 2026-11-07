import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpTrackedProcess } from "@tcode/adapters";
import { tcodeProcessChildProcessesResultSchema } from "@tcode/shared";
import { listChildProcesses } from "./process-child-processes.js";

test("会话占用信息原样带入协议结果，并通过协议校验", () => {
  const tracked: McpTrackedProcess[] = [
    {
      pid: 101,
      serverName: "plugin:demo:search",
      mcpSource: "plugin",
      pluginName: "demo",
      sessionIds: ["session-a"],
    },
    { pid: 102, serverName: "custom-tool", mcpSource: "custom", sessionIds: [] },
  ];

  const result = listChildProcesses(tracked);

  assert.deepEqual(
    result.processes.map((item) => ({ pid: item.pid, sessionIds: item.sessionIds })),
    [
      { pid: 101, sessionIds: ["session-a"] },
      { pid: 102, sessionIds: [] },
    ],
  );
  assert.doesNotThrow(() => tcodeProcessChildProcessesResultSchema.parse(result));
});
