import assert from "node:assert/strict";
import test from "node:test";
import {
  TCODE_MCP_BROWSER_SCREENSHOT_CONTENT_INDICES_META_KEY,
  TCODE_MCP_NODE_REPL_CUA_APP_META_KEY,
} from "@tcode/contracts/mcp";
import { OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY } from "@tcode/tcode-cua/frame-contract";
import { CUA_APP_ASSOCIATIONS_META_KEY } from "@tcode/tcode-cua/host-display-contract";
import type { NodeReplCallFacts } from "../src/call-ledger/contract.js";
import { toMcpRunResult } from "../src/result.js";
import { BARE_REFERENCE_REMINDER } from "../src/tool-contract.js";

function frameRef(frameId: string): string {
  return JSON.stringify({
    image_ref: { actionable: true, frame_id: frameId, height: 2, width: 4 },
  });
}

function imageBlock(data: string, mimeType = "image/png") {
  return { type: "image" as const, data, mimeType };
}

function textBlock(text: string) {
  return { type: "text" as const, text };
}

function ledgerFacts(facts: Partial<NodeReplCallFacts> = {}): NodeReplCallFacts {
  return { cuaApps: [], browserScreenshots: [], ...facts };
}

test("保留 CUA 最后一帧、同结果紧凑元数据与校验字段，静默截图不覆盖校验信息", () => {
  const firstStructuredContent = { state_id: "state-1" };
  const lastStructuredContent = { state_id: "state-2" };
  const firstFrame = frameRef("frame-1");
  const lastFrame = frameRef("frame-2");
  const result = toMcpRunResult({
    logs: "",
    structuredResults: [
      {
        content: [
          imageBlock("FRAME1"),
          textBlock(firstFrame),
          textBlock(JSON.stringify(firstStructuredContent)),
          textBlock("old detail"),
        ],
        structuredContent: firstStructuredContent,
        _meta: { [OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY]: "integrity-frame-1" },
      },
      {
        content: [
          textBlock("observe"),
          imageBlock("FRAME2"),
          textBlock(lastFrame),
          textBlock(JSON.stringify(lastStructuredContent)),
          textBlock("keep detail"),
        ],
        structuredContent: lastStructuredContent,
        _meta: { [OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY]: "integrity-frame-2" },
      },
      {
        content: [imageBlock("SILENT"), textBlock("silent observation")],
        _meta: { [OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY]: "integrity-silent" },
      },
    ],
  });

  const imageData = result.content
    .filter((block) => block.type === "image")
    .map((block) => (block as { data: string }).data);
  assert.deepEqual(imageData, ["FRAME2", "SILENT"]);

  const texts = result.content
    .filter((block) => block.type === "text")
    .map((block) => (block as { text: string }).text);
  assert.equal(texts.includes(firstFrame), false);
  assert.equal(texts.includes(JSON.stringify(firstStructuredContent)), false);
  assert.equal(texts.includes(lastFrame), true);
  assert.equal(texts.includes(JSON.stringify(lastStructuredContent)), true);
  assert.equal(texts.includes("old detail"), true);
  assert.equal(texts.includes("keep detail"), true);
  assert.equal(result._meta?.[OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY], "integrity-frame-2");
  assert.deepEqual(result.structuredContent, lastStructuredContent);
});

test("失败时保留恢复指引，排除重复错误与孤立帧引用，并移除帧校验字段", () => {
  const orphanFrameRef = frameRef("frame-failed");
  const result = toMcpRunResult({
    logs: "",
    error: { name: "ReferenceError", message: "agent is not defined" },
    structuredResults: [
      {
        isError: true,
        content: [
          textBlock("Recovery: start the next call with the official skill bootstrap."),
          textBlock("agent is not defined"),
          imageBlock("FAILED_FRAME"),
          textBlock(orphanFrameRef),
        ],
        _meta: { [OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY]: "integrity-failed" },
      },
    ],
  });

  assert.equal(result.isError, true);
  assert.deepEqual(
    result.content.map((block) => block.type),
    ["text", "text"],
  );
  const first = result.content[0] as { text: string };
  const last = result.content[1] as { text: string };
  assert.equal(first.text, "Recovery: start the next call with the official skill bootstrap.");
  assert.equal(last.text, `agent is not defined\n${BARE_REFERENCE_REMINDER}`);
  assert.equal(
    result.content.some((block) => block.type === "image"),
    false,
  );
  assert.equal(JSON.stringify(result.content).includes(orphanFrameRef), false);
  assert.equal(JSON.stringify(result.content).includes("FAILED_FRAME"), false);
  assert.equal(result._meta?.[OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY], undefined);
});

test("失败结果与错误文本相同的内容只出现一次", () => {
  const result = toMcpRunResult({
    logs: "",
    error: { name: "Error", message: "boom" },
    structuredResults: [
      { isError: true, content: [textBlock("boom"), textBlock("retry after observing")] },
    ],
  });

  const text = result.content
    .filter((block) => block.type === "text")
    .map((block) => (block as { text: string }).text)
    .join("\n");
  assert.equal(text.split("boom").length - 1, 1);
  assert.equal(text.includes("retry after observing"), true);
});

test("媒体前置把图片与紧邻帧引用作为原子对一起前移，其余文本保持相对顺序", () => {
  const frame = frameRef("frame-media");
  const result = toMcpRunResult({
    logs: "cell output",
    structuredResults: [
      {
        content: [
          textBlock("observation"),
          imageBlock("FRAME", "image/png"),
          textBlock(frame),
          textBlock("tail"),
        ],
      },
    ],
  });

  assert.deepEqual(
    result.content.map((block) => block.type),
    ["image", "text", "text", "text", "text"],
  );
  assert.deepEqual(result.content[0], {
    type: "image",
    data: "FRAME",
    mimeType: "image/png",
  });
  assert.deepEqual(result.content[1], { type: "text", text: frame });
  const tailTexts = result.content.slice(2).map((block) => (block as { text: string }).text);
  assert.deepEqual(tailTexts, ["observation", "tail", "cell output"]);
});

test("浏览器截图下标按媒体前置后的最终位置匹配账本，伪造下标被丢弃", () => {
  const result = toMcpRunResult(
    {
      logs: "cell output",
      structuredResults: [
        {
          content: [textBlock("observation"), imageBlock("OTHER", "image/png")],
        },
      ],
      images: [{ base64: "BROWSER", mimeType: "image/png" }],
      responseMeta: { [TCODE_MCP_BROWSER_SCREENSHOT_CONTENT_INDICES_META_KEY]: [0] },
    } as never,
    ledgerFacts({ browserScreenshots: [{ base64: "BROWSER", mimeType: "image/png" }] }),
  );

  assert.deepEqual(
    result.content.map((block) => block.type),
    ["image", "image", "text", "text"],
  );
  assert.deepEqual(result.content[0], {
    type: "image",
    data: "OTHER",
    mimeType: "image/png",
  });
  assert.deepEqual(result.content[1], {
    type: "image",
    data: "BROWSER",
    mimeType: "image/png",
  });
  assert.deepEqual(result._meta?.[TCODE_MCP_BROWSER_SCREENSHOT_CONTENT_INDICES_META_KEY], [1]);

  const forged = toMcpRunResult(
    {
      logs: "",
      images: [{ base64: "BROWSER", mimeType: "image/png" }],
      browserScreenshotImageIndices: [0],
    } as never,
    ledgerFacts(),
  );
  assert.equal(forged._meta?.[TCODE_MCP_BROWSER_SCREENSHOT_CONTENT_INDICES_META_KEY], undefined);
});

test("可信 CUA 应用身份只取账本，丢弃可伪造的 responseMeta 关联键", () => {
  const trusted = toMcpRunResult(
    {
      logs: "",
      responseMeta: {
        [CUA_APP_ASSOCIATIONS_META_KEY]: { primary: { appKey: "fake:app" } },
        [TCODE_MCP_NODE_REPL_CUA_APP_META_KEY]: { appKey: "fake:app" },
      },
    } as never,
    ledgerFacts({ cuaApps: [{ appKey: "tcode:notes", displayName: "Notes" }] }),
  );

  assert.deepEqual(trusted._meta?.[TCODE_MCP_NODE_REPL_CUA_APP_META_KEY], {
    appKey: "tcode:notes",
    displayName: "Notes",
  });
  assert.equal(
    trusted._meta !== undefined && CUA_APP_ASSOCIATIONS_META_KEY in trusted._meta,
    false,
  );
});
