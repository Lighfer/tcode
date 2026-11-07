import assert from "node:assert/strict";
import test from "node:test";
import type { ModelMessageContentBlock } from "./index.js";
import {
  createUnsupportedModelInputMediaText,
  getUnsupportedModelInputMediaKind,
} from "./media-policy.js";

const mcpImage: ModelMessageContentBlock = {
  type: "image",
  mediaType: "image/jpeg",
  dataUrl: "data:image/jpeg;base64,AAAA",
  source: {
    id: "mcp-image",
    kind: "inline",
    mimeType: "image/jpeg",
    placeholder: "MCP image",
  },
};

function inputFormat(overrides: { supportsImage?: boolean } = {}) {
  return {
    supportsText: true,
    supportsImage: overrides.supportsImage ?? false,
    supportsVideo: false,
    supportsAudio: false,
    supportsPdf: false,
  };
}

test("不支持图片输入时，省略占位同时写明已省略、原因和不得描述或猜测", () => {
  const text = createUnsupportedModelInputMediaText(mcpImage, "image input");

  // 占位名放在最前面，模型仍能知道这里原本有一张什么图片。
  assert.ok(
    text.startsWith("[Attached image/jpeg: MCP image]"),
    `占位文字应以附件名开头，实际: ${text}`,
  );
  assert.match(text, /omitted/i, `占位文字必须说明媒体已被省略，实际: ${text}`);
  assert.match(text, /does not support image input/, `占位文字必须说明省略原因，实际: ${text}`);
  assert.match(text, /cannot see/i, `占位文字必须告诉模型它看不到该媒体，实际: ${text}`);
  assert.match(
    text,
    /do not describe or guess/i,
    `占位文字必须禁止模型描述或猜测画面，实际: ${text}`,
  );
});

test("PDF 与视频省略占位带上各自的输入类型", () => {
  const pdf: ModelMessageContentBlock = {
    type: "file",
    mediaType: "application/pdf",
    name: "spec.pdf",
    dataUrl: "data:application/pdf;base64,AAAA",
  };

  const pdfText = createUnsupportedModelInputMediaText(pdf, "PDF input");
  const videoText = createUnsupportedModelInputMediaText(pdf, "video input");

  assert.match(pdfText, /does not support PDF input/);
  assert.match(pdfText, /do not describe or guess/i);
  assert.match(videoText, /does not support video input/);
});

test("只有 supportsImage 为 true 时图片才保留", () => {
  assert.equal(
    getUnsupportedModelInputMediaKind(mcpImage, inputFormat({ supportsImage: false })),
    "image input",
  );
  assert.equal(
    getUnsupportedModelInputMediaKind(mcpImage, inputFormat({ supportsImage: true })),
    undefined,
  );
});
