import assert from "node:assert/strict";
import test from "node:test";
import { modelMessageContentToText } from "@tcode/contracts";
import type { ModelInputFormat, ModelInputMessage } from "../deps.js";
import { projectMessagesForInputFormat } from "./media-capability.js";

function inputFormat(supportsImage: boolean): ModelInputFormat {
  return {
    supportsText: true,
    supportsImage,
    supportsVideo: supportsImage,
    supportsAudio: false,
    supportsPdf: supportsImage,
  };
}

/** 模拟 MCP 工具返回截图：tool 消息的内容数组里带一张 image 块。 */
function mcpToolResultMessage(): ModelInputMessage {
  return {
    role: "tool",
    toolCallId: "call-1",
    toolName: "mcp__video2code__clip_video",
    content: [
      { type: "text", text: "grid 3x3 generated" },
      {
        type: "image",
        mediaType: "image/jpeg",
        dataUrl: "data:image/jpeg;base64,AAAA",
        source: {
          id: "mcp-image",
          kind: "inline",
          mimeType: "image/jpeg",
          placeholder: "MCP image",
        },
      },
    ],
  };
}

test("模型不支持图片时，工具结果里的图片被替换成带不得猜测说明的省略占位", () => {
  const projection = projectMessagesForInputFormat([mcpToolResultMessage()], inputFormat(false));

  assert.equal(projection.omittedImageCount, 1);
  assert.equal(projection.retainedMediaCount, 0);

  const projected = projection.messages[0]!;
  assert.ok(Array.isArray(projected.content), "tool 消息内容应保持数组形态");
  assert.ok(
    projected.content.every((block) => block.type !== "image"),
    "请求副本里不应再有图片块",
  );

  const text = modelMessageContentToText(projected.content);
  assert.match(text, /grid 3x3 generated/, "工具结果里的文字部分必须保留");
  assert.match(text, /\[Attached image\/jpeg: MCP image\]/, "仍需保留这里原本有图片的线索");
  assert.match(text, /omitted/i, "必须说明图片已省略");
  assert.match(text, /cannot see/i, "必须告诉模型它看不到图片");
  assert.match(text, /do not describe or guess/i, "必须禁止模型描述或猜测画面");
});

test("模型支持图片时，工具结果里的图片原样保留", () => {
  const original = mcpToolResultMessage();

  const projection = projectMessagesForInputFormat([original], inputFormat(true));

  assert.equal(projection.omittedMediaCount, 0);
  assert.equal(projection.retainedMediaCount, 1);
  assert.equal(projection.messages[0], original);
});
