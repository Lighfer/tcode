import assert from "node:assert/strict";
import test from "node:test";
import type { TCodeApp } from "../../app/types.js";
import { mapAttachmentRefsToTurnAttachments } from "./attachment-refs.js";

test("本地长文本粘贴引用穿过协议边界时保留来源标记", async () => {
  const mapped = await mapAttachmentRefsToTurnAttachments({} as TCodeApp, [
    {
      ref: "/tmp/pasted-text.txt",
      fileName: "pasted-text.txt",
      mime: "text/plain",
      bytes: 15_360,
      sourceKind: "clipboard-text",
      messageCount: 8,
    },
  ]);

  assert.deepEqual(mapped, [
    {
      path: "/tmp/pasted-text.txt",
      type: "file",
      filename: "pasted-text.txt",
      mimeType: "text/plain",
      sizeBytes: 15_360,
      sourceKind: "clipboard-text",
      messageCount: 8,
    },
  ]);
});

test("附件来源字段彼此独立，缺省字段不补造", async () => {
  const mapped = await mapAttachmentRefsToTurnAttachments({} as TCodeApp, [
    {
      ref: "/tmp/topic-history.txt",
      fileName: "topic-history.txt",
      mime: "text/plain",
      bytes: 4_096,
      sourceKind: "topic-history",
    },
    {
      ref: "/tmp/report.md",
      fileName: "report.md",
      mime: "text/markdown",
      bytes: 2_048,
      messageCount: 3,
    },
  ]);

  assert.deepEqual(mapped, [
    {
      path: "/tmp/topic-history.txt",
      type: "file",
      filename: "topic-history.txt",
      mimeType: "text/plain",
      sizeBytes: 4_096,
      sourceKind: "topic-history",
    },
    {
      path: "/tmp/report.md",
      type: "file",
      filename: "report.md",
      mimeType: "text/markdown",
      sizeBytes: 2_048,
      messageCount: 3,
    },
  ]);
  assert.equal(Object.hasOwn(mapped?.[0] ?? {}, "messageCount"), false);
  assert.equal(Object.hasOwn(mapped?.[1] ?? {}, "sourceKind"), false);
});
