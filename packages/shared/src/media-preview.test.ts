import assert from "node:assert/strict";
import test from "node:test";
import {
  getMediaPreviewFormat,
  isOfficeMimeType,
  isOfficePreviewPayload,
  isTextLikeAttachmentFile,
  isTextLikeMimeType,
  isTextLikePreviewPayload,
  resolveAttachmentSidePanePreviewKind,
} from "./media-preview.js";

test("媒体预览格式按扩展名识别，兼容大小写与 Windows 路径", () => {
  assert.deepEqual(getMediaPreviewFormat("C:\\Media\\clip.MP4"), {
    extension: ".mp4",
    kind: "video",
    mediaType: "video/mp4",
  });
  assert.equal(getMediaPreviewFormat("/tmp/voice.opus")?.kind, "audio");
  assert.equal(getMediaPreviewFormat("/tmp/report.pdf"), null);
});

test("附件右侧预览判定与图片、PDF、视频、Office 和文本类型一致", () => {
  assert.equal(resolveAttachmentSidePanePreviewKind("photo.png", "image/png"), null);
  assert.equal(resolveAttachmentSidePanePreviewKind("report.pdf", "application/pdf"), "pdf");
  assert.equal(
    resolveAttachmentSidePanePreviewKind("REPORT.PDF", "application/octet-stream"),
    "pdf",
  );
  assert.equal(resolveAttachmentSidePanePreviewKind("demo.mp4", "video/mp4"), "video");
  assert.equal(
    resolveAttachmentSidePanePreviewKind("contract.docx", "application/octet-stream"),
    "office",
  );
  assert.equal(
    resolveAttachmentSidePanePreviewKind("budget.xlsm", "application/octet-stream"),
    "office",
  );
  assert.equal(resolveAttachmentSidePanePreviewKind("slides.pptx", "application/zip"), "office");
  assert.equal(resolveAttachmentSidePanePreviewKind("legacy.doc", "application/msword"), null);
  assert.equal(resolveAttachmentSidePanePreviewKind("notes.md", "text/markdown"), "text");
  assert.equal(resolveAttachmentSidePanePreviewKind("app.ts", "text/plain"), "text");
  assert.equal(resolveAttachmentSidePanePreviewKind("archive.zip", "application/zip"), null);
});

test("文本类判定覆盖常见扩展名与 application 文本 MIME", () => {
  assert.equal(isTextLikeMimeType("Text/Plain; charset=utf-8"), true);
  assert.equal(isTextLikeMimeType("application/json"), true);
  assert.equal(isTextLikeMimeType("application/octet-stream"), false);
  assert.equal(isTextLikeAttachmentFile("config.yaml", "application/octet-stream"), true);
  assert.equal(isTextLikeAttachmentFile("data.bin", "application/octet-stream"), false);
});

test("文本类读回校验允许 text/plain 与 octet-stream 同属文本，拒绝跨类伪装", () => {
  assert.equal(isTextLikePreviewPayload("text/plain", "text/markdown"), true);
  assert.equal(
    isTextLikePreviewPayload("text/plain; charset=utf-8", "application/octet-stream"),
    true,
  );
  assert.equal(
    isTextLikePreviewPayload("application/octet-stream", "application/octet-stream"),
    true,
  );
  assert.equal(isTextLikePreviewPayload("application/octet-stream", "text/plain"), false);
  assert.equal(isTextLikePreviewPayload("image/png", "text/plain"), false);
  assert.equal(isTextLikePreviewPayload("text/html", "application/octet-stream"), true);
});

test("Office 读回校验只接受 Office 类型并兼容 octet-stream 授权记录", () => {
  const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  assert.equal(isOfficeMimeType(`${docx}; charset=binary`), true);
  assert.equal(isOfficeMimeType("application/zip"), false);
  assert.equal(isOfficePreviewPayload(docx, docx), true);
  assert.equal(isOfficePreviewPayload(docx, "application/octet-stream"), true);
  assert.equal(isOfficePreviewPayload("application/zip", "application/octet-stream"), false);
  assert.equal(isOfficePreviewPayload(docx, "image/png"), false);
});
