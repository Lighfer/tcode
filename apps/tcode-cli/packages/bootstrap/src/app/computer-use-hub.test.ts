import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginLoadOutcome } from "@tcode/contracts";
import { resolvePluginRuntimeFeatures } from "./plugin-runtime-features.js";
import { resolveTrustedOfficialCuaServerNames } from "../mcp-config.js";
import { createNodeReplMaintenanceResolver } from "./node-repl-maintenance.js";

const plugin = (id: string, enabled = true) => ({ id, enabled, rootPath: "C:/plugin" });
const outcome = (...plugins: ReturnType<typeof plugin>[]) =>
  ({ plugins }) as unknown as Pick<PluginLoadOutcome, "plugins">;

test("Windows 只按有效 Hub 插件启用 Computer Use，旧内置和个人同名来源不接线", () => {
  assert.deepEqual(
    resolvePluginRuntimeFeatures(outcome(plugin("computer-use@tcode-plugins-official")), {
      platform: "win32",
    }),
    {},
  );
  assert.deepEqual(
    resolvePluginRuntimeFeatures(outcome(plugin("computer-use@personal")), { platform: "win32" }),
    {},
  );
  assert.deepEqual(
    resolvePluginRuntimeFeatures(outcome(plugin("computer-use@tcode-hub", false)), {
      platform: "win32",
    }),
    {},
  );
  assert.deepEqual(
    resolvePluginRuntimeFeatures(outcome(plugin("computer-use@tcode-hub")), { platform: "win32" }),
    { computerUse: true },
  );
});

test("Hub 内置 node_repl 取得 broker 注入资格，复制的用户配置和个人来源不继承资格", () => {
  const server = {
    type: "stdio" as const,
    command: "node",
    args: ["server.js"],
    env: { TCODE_PLUGIN_ID: "computer-use@tcode-hub" },
  };
  assert.deepEqual(
    [...resolveTrustedOfficialCuaServerNames({ node_repl: server }, { node_repl: server })],
    ["node_repl"],
  );
  assert.equal(
    resolveTrustedOfficialCuaServerNames({ node_repl: { ...server } }, { node_repl: server }).size,
    0,
  );
  const personal = { ...server, env: { TCODE_PLUGIN_ID: "computer-use@personal" } };
  assert.equal(
    resolveTrustedOfficialCuaServerNames({ node_repl: personal }, { node_repl: personal }).size,
    0,
  );
});

test("维护同名用户 MCP 后保留原配置，不重新装配为可信内置宿主", async () => {
  const config = {
    type: "stdio" as const,
    command: "user-server",
    env: { TCODE_PLUGIN_ID: "computer-use@tcode-hub" },
  };
  const resolveServerConfig = createNodeReplMaintenanceResolver({
    initialBuiltInNodeRepl: undefined,
  } as Parameters<typeof createNodeReplMaintenanceResolver>[0]);
  assert.equal(
    await resolveServerConfig({ serverName: "node_repl", config, connectOptions: {} }),
    config,
  );
});
