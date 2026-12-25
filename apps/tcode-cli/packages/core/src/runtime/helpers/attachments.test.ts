import assert from "node:assert/strict";
import test from "node:test";
import {
  isPartialAttachmentTextRead,
  resolveTurnAttachments,
  summarizeTurnAttachmentsForEvent,
  summarizeResolvedTurnAttachmentsForEvent,
} from "./attachments.js";
import type { FileSystemPort, TraceContext } from "@tcode/contracts";
import type { ResolvedTurnAttachment } from "../types.js";

test("按行数限流的附件读取必须判成截断", () => {
  // 超限文件只取前 2000 行时读取层返回 truncated=false，这里必须补上判定，
  // 否则模型只拿到文件开头，提示词却会声明内容完整。
  assert.equal(
    isPartialAttachmentTextRead({ numLines: 2000, totalLines: 12005, truncated: false }),
    true,
  );
});

test("token 上限硬截的附件读取判成截断", () => {
  assert.equal(
    isPartialAttachmentTextRead({ numLines: 984, totalLines: 12005, truncated: true }),
    true,
  );
});

test("整文件读完不算截断", () => {
  assert.equal(isPartialAttachmentTextRead({ numLines: 2000, totalLines: 2000 }), false);
  assert.equal(
    isPartialAttachmentTextRead({ numLines: 2000, totalLines: 2000, truncated: false }),
    false,
  );
});

test("空文件归一化后的 1/1 不算截断", () => {
  assert.equal(isPartialAttachmentTextRead({ numLines: 1, totalLines: 1 }), false);
});

function resolvedAttachmentOf(preview: { truncated?: boolean; totalLines?: number }) {
  return {
    contentBlock: { type: "text", text: "正文" },
    filename: "测试.md",
    metadata: { preview, sizeBytes: 1024, storageKind: "inline" },
    mime: "text/plain",
    source: { type: "file", path: "/tmp/测试.md", text: { value: "测试.md", start: 0, end: 3 } },
    url: "/tmp/测试.md",
  } as unknown as ResolvedTurnAttachment;
}

test("展示事件元信息带上截断与总行数", () => {
  const metas = summarizeResolvedTurnAttachmentsForEvent([
    resolvedAttachmentOf({ truncated: true, totalLines: 12005 }),
  ]);
  assert.equal(metas?.[0]?.truncated, true);
  assert.equal(metas?.[0]?.totalLines, 12005);
  assert.equal(metas?.[0]?.fileName, "测试.md");
});

test("未截断时不下发截断字段，缺省与 false 保持可区分", () => {
  const metas = summarizeResolvedTurnAttachmentsForEvent([
    resolvedAttachmentOf({ truncated: false, totalLines: 10 }),
  ]);
  assert.equal(metas?.[0]?.truncated, undefined);
  assert.equal(metas?.[0]?.totalLines, undefined);
  assert.equal(metas?.[0]?.sourceKind, undefined);
  assert.equal(metas?.[0]?.messageCount, undefined);
  assert.equal(Object.hasOwn(metas?.[0] ?? {}, "sourceKind"), false);
  assert.equal(Object.hasOwn(metas?.[0] ?? {}, "messageCount"), false);
});

test("带粘贴文本来源标记的本地路径引用延迟读取，不当普通文本内联", async () => {
  const localPath = "/workspace/pasted-text.txt";
  const fileSystemPort = {
    stat: async () => ({
      path: localPath,
      kind: "file",
      sizeBytes: 15_360,
    }),
  } as unknown as FileSystemPort;

  const resolved = await resolveTurnAttachments(
    [
      {
        path: localPath,
        type: "file",
        filename: "pasted-text.txt",
        mimeType: "text/plain",
        sizeBytes: 15_360,
        sourceKind: "clipboard-text",
      },
    ],
    {
      workingDirectory: "/workspace",
      traceContext: {} as TraceContext,
      fileSystemPort,
    },
  );

  assert.equal(resolved.length, 1);
  assert.equal(resolved[0]?.metadata.storageKind, "local_ref");
  assert.match(
    resolved[0]?.contentBlock.type === "text" ? resolved[0].contentBlock.text : "",
    /pasted-text temporary attachment.*deferred/u,
  );
});

test("TurnStarted 展示元信息保留附件来源与消息数量", () => {
  const metas = summarizeTurnAttachmentsForEvent([
    {
      path: "/workspace/pasted-text.txt",
      type: "file",
      sourceKind: "clipboard-text",
      messageCount: 6,
    },
  ]);

  assert.equal(metas?.[0]?.sourceKind, "clipboard-text");
  assert.equal(metas?.[0]?.messageCount, 6);
});

test("解析后的来源元数据随 Resolved 汇总完整透传", async () => {
  const localPath = "/workspace/topic-history.txt";
  const fileSystemPort = {
    stat: async () => ({
      path: localPath,
      kind: "file",
      sizeBytes: 4_096,
    }),
  } as unknown as FileSystemPort;

  const resolved = await resolveTurnAttachments(
    [
      {
        path: localPath,
        type: "file",
        filename: "topic-history.txt",
        mimeType: "text/plain",
        sizeBytes: 4_096,
        sourceKind: "topic-history",
        messageCount: 12,
      },
    ],
    {
      workingDirectory: "/workspace",
      traceContext: {} as TraceContext,
      fileSystemPort,
    },
  );

  assert.equal(resolved.length, 1);
  assert.equal(resolved[0]?.metadata.sourceKind, "topic-history");
  assert.equal(resolved[0]?.metadata.messageCount, 12);
  const metas = summarizeResolvedTurnAttachmentsForEvent(resolved);
  assert.equal(metas?.[0]?.sourceKind, "topic-history");
  assert.equal(metas?.[0]?.messageCount, 12);
});
