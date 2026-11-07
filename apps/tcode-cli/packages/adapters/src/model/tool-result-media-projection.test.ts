import assert from "node:assert/strict";
import test from "node:test";
import type { ModelInputFormat, ModelMessageContent } from "@tcode/contracts";
import {
  toStructuredToolResultText,
  toToolResultMediaUserParts,
} from "./tool-result-media-projection.js";

const textOnlyInputFormat: ModelInputFormat = {
  supportsText: true,
  supportsImage: false,
  supportsVideo: false,
  supportsAudio: false,
  supportsPdf: false,
};

const mcpToolResult: ModelMessageContent = [
  { type: "text", text: "grid 3x3 generated" },
  {
    type: "image",
    mediaType: "image/jpeg",
    dataUrl: "data:image/jpeg;base64,AAAA",
    source: { id: "mcp-image", kind: "inline", mimeType: "image/jpeg", placeholder: "MCP image" },
  },
];

test("结构化工具结果转文字时，不支持图片的模型得到带不得猜测说明的省略占位", () => {
  const text = toStructuredToolResultText(mcpToolResult, { inputFormat: textOnlyInputFormat });

  assert.match(text, /grid 3x3 generated/);
  assert.match(text, /omitted/i);
  assert.match(text, /cannot see/i);
  assert.match(text, /do not describe or guess/i);
});

test("不支持图片的模型不会收到延后的图片 user 消息", () => {
  const parts = toToolResultMediaUserParts(mcpToolResult, {
    apiFormat: "openai-chat-completions",
    inputFormat: textOnlyInputFormat,
    toolName: "mcp__video2code__clip_video",
  });

  assert.deepEqual(parts, []);
});
