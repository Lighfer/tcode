import assert from "node:assert/strict";
import test from "node:test";
import type {
  FilePart,
  MessageId,
  MessageWithParts,
  PartId,
  SessionId,
  TextPart,
} from "@tcode/contracts";
import type { UserInputRow } from "@tcode/shared/tcode-protocol-v4";
import { ProductProjection } from "./product-projection.js";
import { synthesizeEventsFromMessages } from "./transcript-hydration.js";

const SESSION_ID = "session-cold-attachment-source" as SessionId;
const MESSAGE_ID = "message-cold-attachment-source" as MessageId;
const CREATED_AT = 1_700_000_000_000;

function persistedUserMessage(options: {
  metadata?: Record<string, unknown>;
  fileMetadata: NonNullable<FilePart["metadata"]>;
}): MessageWithParts {
  const textPart: TextPart = {
    id: "part-cold-attachment-text" as PartId,
    sessionID: SESSION_ID,
    messageID: MESSAGE_ID,
    type: "text",
    text: "查看主题历史材料",
  };
  const filePart: FilePart = {
    id: "part-cold-attachment-file" as PartId,
    sessionID: SESSION_ID,
    messageID: MESSAGE_ID,
    type: "file",
    mime: "text/plain",
    filename: "topic-history.txt",
    url: "/workspace/topic-history.txt",
    source: {
      type: "file",
      path: "/workspace/topic-history.txt",
      text: {
        value: "topic-history.txt",
        start: 0,
        end: "topic-history.txt".length,
      },
    },
    metadata: options.fileMetadata,
  };
  return {
    info: {
      id: MESSAGE_ID,
      sessionID: SESSION_ID,
      role: "user",
      time: { created: CREATED_AT },
      agent: "tcode-agent",
      ...(options.metadata ? { metadata: options.metadata } : {}),
    },
    parts: [textPart, filePart],
  };
}

function coldProjectionOf(message: MessageWithParts): ProductProjection {
  const events = synthesizeEventsFromMessages([message], {
    sessionId: String(SESSION_ID),
    baseTimestampMs: CREATED_AT,
  });
  const projection = new ProductProjection(SESSION_ID, "cold-attachment-source");
  projection.beginHydrationReplay();
  for (const event of events) {
    projection.applyHydrationEvent(event);
  }
  projection.completeHydrationReplay();
  return projection;
}

function coldAttachmentOf(projection: ProductProjection) {
  const row = projection
    .getSnapshot()
    .rows.window.find((candidate): candidate is UserInputRow => candidate.kind === "userInput");
  assert.ok(row);
  const attachment = row.attachments?.[0];
  assert.ok(attachment);
  return attachment;
}

test("无 intent 的冷恢复从持久 FilePart metadata 恢复来源与消息数", () => {
  const projection = coldProjectionOf(
    persistedUserMessage({
      fileMetadata: {
        originalUrl: "/workspace/topic-history.txt",
        recoverability: "metadata_only",
        sizeBytes: 4_096,
        storageKind: "local_ref",
        sourceKind: "topic-history",
        messageCount: 12,
      },
    }),
  );

  const attachment = coldAttachmentOf(projection);
  assert.equal(attachment.sourceKind, "topic-history");
  assert.equal(attachment.messageCount, 12);
});

test("旧协议 intent 不含 attachmentRefs 时冷恢复仍保留 FilePart 来源信息", () => {
  const projection = coldProjectionOf(
    persistedUserMessage({
      metadata: {
        conversationInputIntent: {
          sourceCommandId: "legacy-command",
          queueItemId: "legacy-queue",
          clientId: "legacy-session-send",
          kind: "sendText",
          text: "查看主题历史材料",
          attachments: [],
          delivery: { requested: "startNow", admitted: "startNow" },
          order: { admissionSeq: 0 },
          steer: { state: "notRequested" },
          dispatch: { state: "drained" },
          admittedAt: CREATED_AT,
        },
      },
      fileMetadata: {
        originalUrl: "/workspace/topic-history.txt",
        recoverability: "metadata_only",
        sizeBytes: 4_096,
        storageKind: "local_ref",
        sourceKind: "topic-history",
        messageCount: 12,
      },
    }),
  );

  const attachment = coldAttachmentOf(projection);
  assert.equal(attachment.sourceKind, "topic-history");
  assert.equal(attachment.messageCount, 12);
});

test("旧 FilePart 缺少来源字段时冷恢复不补造元数据", () => {
  const projection = coldProjectionOf(
    persistedUserMessage({
      fileMetadata: {
        originalUrl: "/workspace/topic-history.txt",
        recoverability: "metadata_only",
        sizeBytes: 4_096,
        storageKind: "local_ref",
      },
    }),
  );

  const attachment = coldAttachmentOf(projection);
  assert.equal(Object.hasOwn(attachment, "sourceKind"), false);
  assert.equal(Object.hasOwn(attachment, "messageCount"), false);
});
