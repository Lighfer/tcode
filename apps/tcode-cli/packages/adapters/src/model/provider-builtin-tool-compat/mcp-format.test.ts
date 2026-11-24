import { describe, expect, it } from "vitest";
import {
  PROVIDER_BUILTIN_TOOL_SERVER_NAME,
  rewriteProviderBuiltinToolContent,
} from "./contract.js";
import { deltaTexts, run, serverToolUse, textBlock } from "./stream-test-helpers.js";

// 新格式：服务端直接下发 mcp_tool_use / mcp_tool_result，结果摘要在结果之后。
describe("provider-builtin-tool-compat upstream MCP format", () => {
  /** serverName 为 null 时不带 server_name（线上漏发的形态）。 */
  const mcpToolUseBlock = (
    id = "call_1",
    serverName: string | null = "4_5v_mcp",
    name = "analyze_image",
  ) => ({
    type: "mcp_tool_use",
    id,
    name,
    ...(serverName === null ? {} : { server_name: serverName }),
    input: {},
  });
  const mcpToolResultBlock = (id = "call_1", isError = false) => ({
    type: "mcp_tool_result",
    tool_use_id: id,
    content: [{ type: "text", text: "ok" }],
    is_error: isError,
  });
  const mcpToolUse = (
    index: number,
    id = "call_1",
    serverName: string | null = "4_5v_mcp",
    name = "analyze_image",
  ) => [
    { type: "content_block_start", index, content_block: mcpToolUseBlock(id, serverName, name) },
    { type: "content_block_stop", index },
  ];
  const mcpToolResult = (index: number, id = "call_1", isError = false) => [
    { type: "content_block_start", index, content_block: mcpToolResultBlock(id, isError) },
    { type: "content_block_stop", index },
  ];
  /** 服务端渲染的结果摘要：真实流与服务端文档示例都是这个形态。 */
  const summary = (toolName: string, body = "ok") =>
    `**Output:**\n**${toolName}_result_summary:** ${body}`;

  it("passes upstream MCP blocks through and drops their rendered copies", () => {
    const output = run([
      ...textBlock(0, "**🌐 Built-in Tool: analyze_image**"),
      ...mcpToolUse(1),
      ...mcpToolResult(2),
      ...textBlock(3, summary("analyze_image")),
      ...textBlock(4, "答案"),
    ]);
    expect(output).toEqual([...mcpToolUse(1), ...mcpToolResult(2), ...textBlock(4, "答案")]);
  });

  it("drops the rendered copies around parallel upstream MCP calls", () => {
    const output = run([
      ...textBlock(0, "**🌐 Built-in Tool: analyze_image**"),
      ...mcpToolUse(1, "call_1"),
      ...textBlock(2, "**🌐 Built-in Tool: webReader**"),
      ...mcpToolUse(3, "call_2", "web_reader", "webReader"),
      ...mcpToolResult(4, "call_1"),
      ...textBlock(5, summary("analyze_image", "first")),
      ...mcpToolResult(6, "call_2", true),
      ...textBlock(7, summary("webReader", "MCP error 400")),
      ...textBlock(8, "答案"),
    ]);
    expect(output).toEqual([
      ...mcpToolUse(1, "call_1"),
      ...mcpToolUse(3, "call_2", "web_reader", "webReader"),
      ...mcpToolResult(4, "call_1"),
      ...mcpToolResult(6, "call_2", true),
      ...textBlock(8, "答案"),
    ]);
  });

  it("drops a summary whose prefix and label arrive split across deltas", () => {
    const output = run([
      ...mcpToolUse(0),
      ...mcpToolResult(1),
      { type: "content_block_start", index: 2, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 2, delta: { type: "text_delta", text: "**Out" } },
      { type: "ping" },
      {
        type: "content_block_delta",
        index: 2,
        delta: { type: "text_delta", text: "put:**\n**analyze_image_res" },
      },
      {
        type: "content_block_delta",
        index: 2,
        delta: { type: "text_delta", text: "ult_summary:** ok" },
      },
      { type: "content_block_stop", index: 2 },
    ]);
    expect(deltaTexts(output)).toEqual([]);
  });

  it("drops the next call header when a result arrives without its summary", () => {
    const output = run([
      ...textBlock(0, "**🌐 Built-in Tool: analyze_image**"),
      ...mcpToolUse(1, "call_1"),
      ...mcpToolResult(2, "call_1"),
      ...textBlock(3, "**🌐 Built-in Tool: webReader**"),
      ...mcpToolUse(4, "call_2"),
      ...mcpToolResult(5, "call_2"),
      ...textBlock(6, "答案"),
    ]);
    expect(output).toEqual([
      ...mcpToolUse(1, "call_1"),
      ...mcpToolResult(2, "call_1"),
      ...mcpToolUse(4, "call_2"),
      ...mcpToolResult(5, "call_2"),
      ...textBlock(6, "答案"),
    ]);
  });

  it.each([
    [
      "a bold answer after the paired result",
      [...mcpToolUse(0), ...mcpToolResult(1)],
      "**结论：** 图片包含一辆红色汽车",
    ],
    ["summary-like text before any result", mcpToolUse(0), "**Output:** copy"],
    [
      "header-like text after the result with no call after it",
      [...mcpToolUse(0), ...mcpToolResult(1)],
      "**🌐 正文",
    ],
    [
      "a model answer labelled **Output:** after the paired result",
      [...mcpToolUse(0), ...mcpToolResult(1)],
      "**Output:** 正常最终回答",
    ],
    [
      "a model answer labelled **Output:** after an error result",
      [...mcpToolUse(0), ...mcpToolResult(1, "call_1", true)],
      "**Output:** 正常最终回答",
    ],
    [
      "a summary labelled for a different tool",
      [...mcpToolUse(0), ...mcpToolResult(1)],
      summary("webReader"),
    ],
  ])("keeps %s", (_label, before, answer) => {
    const output = run([...before, ...textBlock(2, answer)]);
    expect(deltaTexts(output)).toEqual([answer]);
  });

  it("keeps a model answer labelled **Output:** that arrives split across deltas", () => {
    const deltas = ["**Out", "put:** 正常", "最终回答"];
    const output = run([
      ...mcpToolUse(0),
      ...mcpToolResult(1),
      { type: "content_block_start", index: 2, content_block: { type: "text", text: "" } },
      ...deltas.map((text) => ({
        type: "content_block_delta",
        index: 2,
        delta: { type: "text_delta", text },
      })),
      { type: "content_block_stop", index: 2 },
      ...textBlock(3, "补充"),
    ]);
    expect(deltaTexts(output)).toEqual([...deltas, "补充"]);
  });

  it("keeps a summary the stream cut off before its block stopped", () => {
    const output = run([
      ...mcpToolUse(0),
      ...mcpToolResult(1),
      { type: "content_block_start", index: 2, content_block: { type: "text", text: "" } },
      {
        type: "content_block_delta",
        index: 2,
        delta: { type: "text_delta", text: "**Output:** partial" },
      },
    ]);
    expect(deltaTexts(output)).toEqual(["**Output:** partial"]);
  });

  it("fills in a missing server_name on an upstream MCP call", () => {
    expect(run(mcpToolUse(0, "call_1", null))).toEqual(
      mcpToolUse(0, "call_1", PROVIDER_BUILTIN_TOOL_SERVER_NAME),
    );
    expect(rewriteProviderBuiltinToolContent([mcpToolUseBlock("call_1", null)])).toEqual({
      changed: true,
      content: [mcpToolUseBlock("call_1", PROVIDER_BUILTIN_TOOL_SERVER_NAME)],
    });
  });

  it("drops an MCP result that no call in the message paired", () => {
    const output = run([
      ...mcpToolUse(0),
      { type: "content_block_start", index: 1, content_block: mcpToolResultBlock("call_other") },
      { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "stray" } },
      { type: "content_block_stop", index: 1 },
      ...textBlock(2, "答案"),
    ]);
    expect(output).toEqual([...mcpToolUse(0), ...textBlock(2, "答案")]);

    expect(
      rewriteProviderBuiltinToolContent([
        mcpToolUseBlock(),
        mcpToolResultBlock("call_other"),
        { type: "text", text: "答案" },
      ]),
    ).toEqual({ changed: true, content: [mcpToolUseBlock(), { type: "text", text: "答案" }] });
  });

  it("pairs calls and results across the two formats within one message", () => {
    const output = run([
      ...serverToolUse(0),
      ...mcpToolResult(1, "call_1"),
      ...mcpToolUse(2, "call_2"),
      {
        type: "content_block_start",
        index: 3,
        content_block: { type: "tool_result", tool_use_id: "call_2", content: "ok" },
      },
      { type: "content_block_stop", index: 3 },
    ]);
    expect(
      output
        .filter((event) => event.type === "content_block_start")
        .map((event) => event.content_block),
    ).toEqual([
      expect.objectContaining({ type: "mcp_tool_use", id: "call_1" }),
      mcpToolResultBlock("call_1"),
      mcpToolUseBlock("call_2"),
      expect.objectContaining({ type: "mcp_tool_result", tool_use_id: "call_2" }),
    ]);
  });

  it("leaves upstream MCP blocks untouched in non-streaming content", () => {
    const content = [mcpToolUseBlock(), mcpToolResultBlock(), { type: "text", text: "答案" }];
    expect(rewriteProviderBuiltinToolContent(content)).toEqual({ changed: false, content });
  });
});
