import assert from "node:assert/strict";
import test from "node:test";
import type { TCodeMcpServerStatusSnapshot, TCodePluginInfo } from "@tcode/shared";
import {
  buildPluginMcpServerItems,
  groupPluginMcpServersByPlugin,
} from "../src/settings/pluginManagedResourceGroups.js";
import { summarizeToolDefinitions } from "../src/settings/toolDefinitionBudget.js";

function createPlugin(overrides: Partial<TCodePluginInfo> & { name: string }): TCodePluginInfo {
  return {
    id: `${overrides.name}@market`,
    enabled: true,
    source: "market",
    marketplace: "market",
    skillRootCount: 0,
    commandRootCount: 0,
    mcpServerNames: [],
    rootPath: `/plugins/${overrides.name}`,
    ...overrides,
  };
}

function createSnapshot(
  overrides: Partial<TCodeMcpServerStatusSnapshot> = {},
): TCodeMcpServerStatusSnapshot {
  return {
    status: "connected",
    transport: "stdio",
    toolCount: 3,
    updatedAt: "2026-11-07T00:00:00.000Z",
    ...overrides,
  };
}

test("插件 MCP 条目携带运行时快照里的工具定义体量", () => {
  const plugin = createPlugin({
    name: "alpha",
    mcpServerNames: ["plugin:alpha:docs"],
    declaredMcpServerNames: ["docs"],
  });

  const items = buildPluginMcpServerItems([plugin], "", {
    "plugin:alpha:docs": createSnapshot({ toolCount: 5, toolDefinitionTokens: 1200 }),
  });

  assert.equal(items.length, 1);
  assert.equal(items[0]?.toolCount, 5);
  assert.equal(items[0]?.toolDefinitionTokens, 1200);
});

test("快照没有体量字段时条目保持未测得，不补 0", () => {
  const plugin = createPlugin({
    name: "alpha",
    mcpServerNames: ["plugin:alpha:docs"],
    declaredMcpServerNames: ["docs"],
  });

  const items = buildPluginMcpServerItems([plugin], "", {
    "plugin:alpha:docs": createSnapshot({ toolCount: 5 }),
  });

  assert.equal(items[0]?.toolDefinitionTokens, undefined);
  assert.equal(summarizeToolDefinitions(items), null);
});

test("插件停用时不套用运行时快照，也就没有体量", () => {
  const plugin = createPlugin({
    name: "alpha",
    enabled: false,
    mcpServerNames: [],
    declaredMcpServerNames: ["docs"],
  });

  const items = buildPluginMcpServerItems([plugin], "", {
    "plugin:alpha:docs": createSnapshot({ toolDefinitionTokens: 900 }),
  });

  assert.equal(items.length, 1);
  assert.equal(items[0]?.toolDefinitionTokens, undefined);
});

test("按插件分组后各自合计，只统计已测得的服务器", () => {
  const alpha = createPlugin({
    name: "alpha",
    mcpServerNames: ["plugin:alpha:docs", "plugin:alpha:search"],
    declaredMcpServerNames: ["docs", "search"],
  });
  const beta = createPlugin({
    name: "beta",
    mcpServerNames: ["plugin:beta:files"],
    declaredMcpServerNames: ["files"],
  });

  const items = buildPluginMcpServerItems([alpha, beta], "", {
    "plugin:alpha:docs": createSnapshot({ toolCount: 4, toolDefinitionTokens: 800 }),
    "plugin:alpha:search": createSnapshot({ toolCount: 2 }),
    "plugin:beta:files": createSnapshot({ toolCount: 6, toolDefinitionTokens: 2400 }),
  });
  const groups = groupPluginMcpServersByPlugin(items);

  const summaries = Object.fromEntries(
    groups.map((group) => [group.pluginName, summarizeToolDefinitions(group.items)]),
  );

  assert.deepEqual(summaries.alpha, {
    measuredServerCount: 1,
    unmeasuredServerCount: 1,
    toolCount: 4,
    tokens: 800,
  });
  assert.deepEqual(summaries.beta, {
    measuredServerCount: 1,
    unmeasuredServerCount: 0,
    toolCount: 6,
    tokens: 2400,
  });
});
