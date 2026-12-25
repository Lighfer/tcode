import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  TCODE_PROTOCOL_NAME,
  TCODE_PROTOCOL_VERSION,
  tcodeSessionStateSnapshotSchema,
} from "@tcode/shared";
import { setDataBaseDir } from "../src/paths.js";
import { TaskIndexRepo } from "../src/session/taskIndexRepo.js";
import { createTCodeTaskServiceAdapter } from "../src/tcode-agent/tcodeTaskServiceAdapter.js";

test("任务快照保留文件材料来源和消息数，兼容旧记录与未知元数据", async (t) => {
  const sessionId = "history-session";
  const workspacePath = "/example/workspace";
  const messageId = "user-1";
  const metadata = [
    { sourceKind: "topic-history", messageCount: 7 },
    { sourceKind: "clipboard-text", messageCount: 0 },
    {},
    { sourceKind: "unknown", messageCount: -2 },
  ];
  const snapshot = tcodeSessionStateSnapshotSchema.parse({
    protocol: { name: TCODE_PROTOCOL_NAME, version: TCODE_PROTOCOL_VERSION },
    session: {
      sessionId,
      workspace: { workspacePath, workspaceKey: workspacePath },
      sessionKind: "interactive",
      title: "材料归纳",
      mode: "build",
      status: "idle",
      createdAt: 1,
      updatedAt: 2,
    },
    settings: {
      model: { available: [] },
      thoughtLevel: { enabled: false, available: [] },
      mode: { current: "build" },
    },
    projection: {
      sessionId,
      status: "idle",
      mode: "build",
      turnCount: 1,
      totalTokenCount: 0,
      contextUsed: 0,
      contextWindow: 200_000,
      pendingPermissions: [],
      activeToolCalls: [],
      backgroundJobs: [],
    },
    runtime: { eventSeq: 2, stateRevision: 1, pendingRequestIds: [] },
    messages: [
      {
        info: { messageId, sessionId, role: "user", time: { created: 1 }, agent: "build" },
        parts: [
          { type: "text", partId: "text", messageId, sessionId, text: "整理以下材料" },
          ...metadata.map((source, index) => ({
            type: "file",
            partId: `part-${index}`,
            messageId,
            sessionId,
            filename: `${index}.txt`,
            mime: "text/plain",
            url: `/tmp/${index}.txt`,
            metadata: { ...source, sizeBytes: 12, originalUrl: `/tmp/${index}.txt` },
          })),
        ],
      },
    ],
  });
  type Options = Parameters<typeof createTCodeTaskServiceAdapter>[0];
  const dir = await mkdtemp(join(tmpdir(), "tcode-attachment-recovery-"));
  setDataBaseDir(dir);
  const taskIndexRepo = new TaskIndexRepo(join(dir, "tasks.sqlite"));
  const disposable = () => ({ dispose() {} });
  const service = createTCodeTaskServiceAdapter({
    tcodeAgentService: {
      resumeSession: async () => snapshot,
      disposeAll() {},
    } as unknown as Options["tcodeAgentService"],
    taskIndexRepo,
    taskIndexSyncer: {
      onSessionTerminalEvent: disposable,
      onSessionReadyEvent: disposable,
      disposeAll() {},
    } as unknown as Options["taskIndexSyncer"],
  });
  t.after(async () => {
    service.disposeAll();
    setDataBaseDir(null);
    await rm(dir, { recursive: true, force: true });
  });
  for (const clientMode of ["desktop-continuous", "web-remote-replayable"] as const) {
    const task = await service.getTaskSnapshot({
      taskId: sessionId,
      workspacePath,
      clientMode,
      resumeModelPolicy: "ui-resolved-only",
    });
    assert.deepEqual(
      task?.messages[0]?.attachments,
      metadata.map((source, index) => ({
        kind: "file",
        filename: `${index}.txt`,
        mimeType: "text/plain",
        sizeBytes: 12,
        localPath: `/tmp/${index}.txt`,
        ...(index < 2 ? source : {}),
      })),
      clientMode,
    );
  }
});
