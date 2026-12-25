import assert from "node:assert/strict";
import test from "node:test";
import type {
  FileSystemPort,
  MessageId,
  MessagePart,
  SessionId,
  TraceContext,
  TraceId,
} from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import { resolveTurnAttachments } from "../helpers/attachments.js";
import { persistMessage, persistPart, persistUserPrompt } from "./message-persistence.js";

test("无 intent 持久化用户输入时 FilePart metadata 仍保存来源与消息数", async () => {
  const sessionId = "session-persist-attachment-source" as SessionId;
  const messageId = "message-persist-attachment-source" as MessageId;
  const localPath = "/workspace/topic-history.txt";
  const persistedMessages: unknown[] = [];
  const persistedParts: MessagePart[] = [];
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

  const runtime = {
    sessionId,
    latestConversationMessageId: undefined,
    sessionStore: {
      saveMessage: async (input: unknown) => {
        persistedMessages.push(input);
      },
      savePart: async (input: MessagePart) => {
        persistedParts.push(input);
      },
    },
    config: { agentName: "tcode-agent" },
    getTools: () => [],
    getSessionModelSelection: () => undefined,
    persistMessage,
    persistPart,
  } as unknown as AgentRuntimeInternal;

  await persistUserPrompt.call(runtime, messageId, "查看主题历史", resolved, {
    traceId: "trace-persist-attachment-source" as TraceId,
  });

  assert.equal(persistedMessages.length, 1);
  const filePart = persistedParts.find(
    (part): part is Extract<MessagePart, { type: "file" }> => part.type === "file",
  );
  assert.ok(filePart);
  assert.equal(filePart.metadata?.sourceKind, "topic-history");
  assert.equal(filePart.metadata?.messageCount, 12);
});
