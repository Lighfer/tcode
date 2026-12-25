import assert from "node:assert/strict";
import test from "node:test";
import { taskStreamMirrorPublishOpSchema } from "./task-realtime-core.js";
import { tcodePromptAttachmentSchema } from "./validation.js";

test("旧协议文件附件校验保留文本材料来源与消息数量", () => {
  const parsed = tcodePromptAttachmentSchema.parse({
    kind: "file",
    filename: "pasted-text.txt",
    mimeType: "text/plain",
    sizeBytes: 15_360,
    localPath: "/tmp/pasted-text.txt",
    sourceKind: "clipboard-text",
    messageCount: 4,
  });

  assert.equal(parsed.kind, "file");
  if (parsed.kind !== "file") return;
  assert.equal(parsed.sourceKind, "clipboard-text");
  assert.equal(parsed.messageCount, 4);
});

test("远程任务镜像的 user_message 接受带来源与消息数量的文件附件并拒绝非法值", () => {
  const baseOp = {
    kind: "user_message" as const,
    messageId: "msg-1",
    content: "继续",
    timestamp: 1_760_000_000_000,
  };
  const parsed = taskStreamMirrorPublishOpSchema.parse({
    ...baseOp,
    attachments: [
      {
        kind: "file",
        filename: "pasted-text.txt",
        mimeType: "text/plain",
        sizeBytes: 15_360,
        localPath: "/tmp/pasted-text.txt",
        sourceKind: "clipboard-text",
        messageCount: 3,
      },
    ],
  });
  assert.equal(parsed.kind, "user_message");
  if (parsed.kind !== "user_message") return;
  const fileAttachment = parsed.attachments?.[0];
  assert.equal(fileAttachment?.kind, "file");
  if (fileAttachment?.kind !== "file") return;
  assert.equal(fileAttachment.sourceKind, "clipboard-text");
  assert.equal(fileAttachment.messageCount, 3);

  const invalidSource = taskStreamMirrorPublishOpSchema.safeParse({
    ...baseOp,
    attachments: [
      {
        kind: "file",
        filename: "pasted-text.txt",
        mimeType: "text/plain",
        sizeBytes: 15_360,
        sourceKind: "attachment",
      },
    ],
  });
  assert.equal(invalidSource.success, false);
  const negativeCount = taskStreamMirrorPublishOpSchema.safeParse({
    ...baseOp,
    attachments: [
      {
        kind: "file",
        filename: "pasted-text.txt",
        mimeType: "text/plain",
        sizeBytes: 15_360,
        messageCount: -1,
      },
    ],
  });
  assert.equal(negativeCount.success, false);
});
