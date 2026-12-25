import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createNodeReplMcpRuntime, type NodeReplMcpRuntime } from "../src/server.js";

const ISOLATED_ENV_KEYS = [
  "TCODE_CUA_PERMISSION_BROKER_SOCKET",
  "TCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER",
  "TCODE_NODE_REPL_BROWSER_BROKER_SOCKET",
  "TCODE_NODE_REPL_BROWSER_BROKER_TOKEN",
] as const;

test("已撤销的无进展提示文件与运行接线均不存在", () => {
  assert.equal(existsSync(new URL("../src/no-progress-guard.ts", import.meta.url)), false);
  const serverSource = readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(serverSource, /no-progress-guard|createNoProgressGuard|no-progress hint/u);
});

test("同一轮次重复调用 js 不再追加无进展提示或改写成功语义", async () => {
  const previousEnv = new Map<string, string | undefined>();
  for (const key of ISOLATED_ENV_KEYS) {
    previousEnv.set(key, process.env[key]);
    delete process.env[key];
  }
  let runtime: NodeReplMcpRuntime | undefined;
  let client: Client | undefined;
  try {
    runtime = createNodeReplMcpRuntime({
      executeJs: async () => ({ logs: "" }),
    });
    client = new Client({ name: "node-repl-no-progress-test", version: "0.1.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await runtime.server.connect(serverTransport);
    await client.connect(clientTransport);

    for (let index = 0; index < 30; index += 1) {
      const result = await client.callTool({
        name: "js",
        arguments: { code: "// repeated cell", title: "本轮结束" },
        _meta: {
          "com.tcode/request-context": {
            runtime_scope: "main",
            session_id: "session-no-progress",
            turn_id: "turn-no-progress",
          },
        },
      });
      assert.equal(result.isError, undefined);
      assert.deepEqual(result.content, [{ type: "text", text: "(no output)" }]);
      assert.equal(JSON.stringify(result.content).includes("[node_repl]"), false);
      assert.equal(JSON.stringify(result.content).includes("You may end this turn."), false);
    }
  } finally {
    await client?.close();
    runtime?.dispose();
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
