import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateTokens } from "@tcode/shared";
import type { McpToolDescriptor } from "@tcode/contracts";
import { estimateMcpToolDefinitionTokens } from "./tool-definition-tokens.js";

function descriptor(overrides: Partial<McpToolDescriptor> = {}): McpToolDescriptor {
  return {
    serverName: "demo",
    toolName: "echo",
    description: "回显输入内容",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "要回显的文本" } },
      required: ["text"],
    },
    ...overrides,
  };
}

test("没有工具时估算为 0", () => {
  assert.equal(estimateMcpToolDefinitionTokens([]), 0);
});

test("按名称、描述与入参 Schema 的 JSON 文本累加估算值", () => {
  const tool = descriptor();
  const expected = estimateTokens(
    JSON.stringify({
      name: tool.toolName,
      description: tool.description,
      inputSchema: tool.inputSchema,
    }),
  );

  assert.equal(estimateMcpToolDefinitionTokens([tool]), expected);
  assert.ok(expected > 0, "含描述与 Schema 的工具估算值应大于 0");
  assert.equal(estimateMcpToolDefinitionTokens([tool, tool]), expected * 2);
});

test("只统计对模型可见的工具，仅供应用界面调用的工具不计入", () => {
  const modelTool = descriptor({ toolName: "visible", visibility: ["model", "app"] });
  const appOnlyTool = descriptor({ toolName: "app_only", visibility: ["app"] });

  assert.equal(
    estimateMcpToolDefinitionTokens([modelTool, appOnlyTool]),
    estimateMcpToolDefinitionTokens([modelTool]),
  );
  assert.equal(estimateMcpToolDefinitionTokens([appOnlyTool]), 0);
});

test("通过 ui.visibility 声明的仅应用工具同样不计入", () => {
  const uiAppOnly = descriptor({
    toolName: "ui_app_only",
    ui: { resourceUri: "ui://demo/panel", visibility: ["app"] },
  });

  assert.equal(estimateMcpToolDefinitionTokens([uiAppOnly]), 0);
});

test("缺少描述时按空描述估算，不抛出异常", () => {
  const tool = descriptor({ description: undefined });

  assert.ok(estimateMcpToolDefinitionTokens([tool]) > 0);
});
