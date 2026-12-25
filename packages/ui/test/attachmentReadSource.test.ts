import assert from "node:assert/strict";
import test from "node:test";
import {
  createAttachmentByteReadSource,
  createBlobAttachmentReader,
  createSentAttachmentReader,
  createUrlAttachmentReader,
  withAttachmentReadErrors,
} from "../src/attachment-preview/attachmentReadSource.js";

test("输入框 Blob 读取来源按范围切片，媒体地址只创建一次并登记回收", async () => {
  const blob = new Blob(["abcdefghij"], { type: "text/plain" });
  const controller = new AbortController();
  const tracked: string[] = [];
  const reader = createBlobAttachmentReader({
    blob,
    mediaType: "application/octet-stream",
    signal: controller.signal,
    trackObjectUrl: (url) => tracked.push(url),
  });

  assert.equal(await reader.size(), 10);
  assert.equal(new TextDecoder().decode(await reader.readRange(2, 4)), "cdef");
  assert.equal((await reader.readAll()).mediaType, "text/plain");

  const firstUrl = await reader.mediaUrl();
  const secondUrl = await reader.mediaUrl();
  assert.match(firstUrl, /^blob:/);
  assert.equal(secondUrl, firstUrl);
  assert.deepEqual(tracked, [firstUrl]);

  controller.abort();
  await assert.rejects(() => reader.readRange(0, 1), /aborted/i);
  await assert.rejects(() => reader.readAll(), /aborted/i);
  await assert.rejects(() => reader.mediaUrl(), /aborted/i);
  URL.revokeObjectURL(firstUrl);
});

test("只有播放地址的输入框来源不提供字节读取", async () => {
  const reader = createUrlAttachmentReader("tcode-media://session/video-1");
  assert.equal(await reader.size(), null);
  assert.equal(await reader.mediaUrl(), "tcode-media://session/video-1");
  await assert.rejects(() => reader.readAll(), /only supports media/);
  await assert.rejects(() => reader.readRange(0, 1), /only supports media/);
});

test("已发送附件按 chunk 上限分段拼接，并尊重 totalBytes 和 nextOffset", async () => {
  const calls: Array<{ offset: number; limit: number }> = [];
  const controller = new AbortController();
  const tracked: string[] = [];
  const bytes = new TextEncoder().encode("0123456789");
  const reader = createSentAttachmentReader({
    params: { sessionId: "session-1", ref: "attachment-1", signal: controller.signal },
    mediaType: "application/pdf",
    chunkMaxBytes: 4,
    attachmentRead: async () => ({ bytes, mediaType: "application/pdf" }),
    attachmentReadRange: async (params) => {
      calls.push({ offset: params.offset, limit: params.limit });
      const end = Math.min(params.offset + params.limit, bytes.byteLength);
      return {
        bytes: bytes.slice(params.offset, end),
        mediaType: "application/pdf",
        totalBytes: bytes.byteLength,
        nextOffset: end < bytes.byteLength ? end : null,
      };
    },
    trackObjectUrl: (url) => tracked.push(url),
  });

  assert.equal(await reader.size(), 10);
  assert.equal(new TextDecoder().decode(await reader.readRange(1, 7)), "1234567");
  assert.deepEqual(calls, [
    { offset: 0, limit: 1 },
    { offset: 1, limit: 4 },
    { offset: 5, limit: 3 },
  ]);
  const full = await reader.readAll();
  assert.equal(full.mediaType, "application/pdf");
  assert.equal(full.bytes.byteLength, 10);
  assert.deepEqual(tracked, []);
});

test("已发送附件的媒体地址区分本机协议 URL 与字节 Blob URL", async () => {
  const controller = new AbortController();
  const tracked: string[] = [];
  const base = {
    params: { sessionId: "session-1", ref: "attachment-1", signal: controller.signal },
    mediaType: "video/mp4",
    chunkMaxBytes: 1024,
    attachmentReadRange: async () => {
      throw new Error("unexpected range read");
    },
  };
  const localReader = createSentAttachmentReader({
    ...base,
    attachmentRead: async () => ({
      url: "tcode-media://session/video-local",
      mediaType: "video/mp4",
    }),
    trackObjectUrl: (url) => tracked.push(url),
  });
  assert.equal(await localReader.mediaUrl(), "tcode-media://session/video-local");
  assert.deepEqual(tracked, []);

  const blobReader = createSentAttachmentReader({
    ...base,
    attachmentRead: async () => ({
      bytes: new TextEncoder().encode("video-bytes"),
      mediaType: "video/webm",
    }),
    trackObjectUrl: (url) => tracked.push(url),
  });
  const blobUrl = await blobReader.mediaUrl();
  assert.match(blobUrl, /^blob:/);
  assert.deepEqual(tracked, [blobUrl]);
  URL.revokeObjectURL(blobUrl);
});

test("附件读取来源适配文本解码、二进制嗅探与截断标记", async () => {
  const textReader = createSentAttachmentReader({
    params: { sessionId: "s", ref: "r", signal: new AbortController().signal },
    mediaType: "text/markdown",
    chunkMaxBytes: 64,
    attachmentRead: async () => ({ bytes: new Uint8Array(), mediaType: "text/markdown" }),
    attachmentReadRange: async (params) => {
      const bytes = new TextEncoder().encode("hello world");
      return {
        bytes: bytes.slice(params.offset, params.offset + params.limit),
        mediaType: "text/markdown",
        totalBytes: bytes.byteLength,
        nextOffset: null,
      };
    },
    trackObjectUrl: () => undefined,
  });
  const source = createAttachmentByteReadSource(textReader, "text/markdown");
  const stat = await source.fileService.stat({ path: "/repo/notes.md" });
  assert.equal(stat.size, 11);
  const slice = await source.fileService.readTextFile({
    path: "/repo/notes.md",
    offset: 0,
    length: 5,
  });
  assert.equal(slice.content, "hello");
  assert.equal(slice.bytesRead, 5);
  assert.equal(slice.totalBytes, 11);
  assert.equal(slice.truncated, true);
  assert.equal(slice.isBinary, false);

  const binaryReader = createBlobAttachmentReader({
    blob: new Blob([new Uint8Array([1, 0, 2])], { type: "application/octet-stream" }),
    mediaType: "application/octet-stream",
    signal: new AbortController().signal,
    trackObjectUrl: () => undefined,
  });
  const binarySource = createAttachmentByteReadSource(binaryReader, "application/octet-stream");
  const binarySlice = await binarySource.fileService.readTextFile({
    path: "/repo/data.bin",
  });
  assert.equal(binarySlice.content, "");
  assert.equal(binarySlice.isBinary, true);

  const prepared = await binarySource.mediaPreviewService!.prepare({ path: "/repo/data.bin" });
  assert.equal(prepared.kind, "local-url");
  if (prepared.kind === "local-url") {
    assert.equal(prepared.size, 0);
    assert.match(prepared.url, /^blob:/);
    URL.revokeObjectURL(prepared.url);
  }
});

test("读取错误统一替换为不可预览文案，取消错误原样抛出且不改变原因", async () => {
  const controller = new AbortController();
  const failure = Object.assign(new Error("fault.attachment.previewRefNotAuthorized"), {
    code: "FAULT",
  });
  const source = createAttachmentByteReadSource(
    {
      size: async () => 1,
      readRange: async () => {
        throw failure;
      },
      readAll: async () => {
        throw failure;
      },
      mediaUrl: async () => "tcode-media://x",
    },
    "text/plain",
  );
  const guarded = withAttachmentReadErrors(source, {
    unavailableMessage: "这个附件已无法预览。",
    signal: controller.signal,
    logContext: { tabId: "tab-1", source: "sent", mediaType: "text/plain" },
  });

  await assert.rejects(
    () => guarded.fileService.readFileRange({ path: "/repo/a.txt", offset: 0, length: 1 }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, "这个附件已无法预览。");
      assert.equal(error.cause, failure);
      return true;
    },
  );

  controller.abort();
  await assert.rejects(
    () => guarded.fileService.readFileRange({ path: "/repo/a.txt", offset: 0, length: 1 }),
    (error: unknown) => error === controller.signal.reason,
  );
});
