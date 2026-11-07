import assert from "node:assert/strict";
import test from "node:test";
import { RewindScope, SessionEventType, type SessionEvent } from "@tcode/contracts";
import { readConversationFileChangesFromEvents } from "./cold-file-change-summaries.js";

const MESSAGE_ID = "message_user_1";
const SNAPSHOT_REF = "artifact://apply-patch-checkpoint";

/** 与 ApplyPatch 检查点工件同形：新增、更新、删除各一个文件，删除的变更后内容为 null。 */
const APPLY_PATCH_ARTIFACT = {
  version: 1,
  kind: "workspace_file_before_change",
  createdAt: "2026-01-01T00:00:00.000Z",
  toolCallId: "call_apply_patch",
  toolName: "ApplyPatch",
  files: [
    {
      path: "/ws/created.txt",
      existedBefore: false,
      beforeContent: null,
      afterContent: "hello\nworld\n",
      structuredPatch: [],
    },
    {
      path: "/ws/update.txt",
      existedBefore: true,
      beforeContent: "one\ntwo\n",
      afterContent: "one\nTWO\n",
      structuredPatch: [],
    },
    {
      path: "/ws/gone.txt",
      existedBefore: true,
      beforeContent: "bye\nbye\n",
      afterContent: null,
      structuredPatch: [],
    },
  ],
};

function checkpointEvents(): SessionEvent[] {
  return [
    {
      type: SessionEventType.CheckpointCreated,
      turnId: "turn_1",
      payload: {
        checkpointId: "checkpoint_1",
        messageId: MESSAGE_ID,
        targetMessageId: MESSAGE_ID,
        scope: RewindScope.Workspace,
        snapshotRef: SNAPSHOT_REF,
        fileCount: 3,
      },
    } as unknown as SessionEvent,
  ];
}

test("冷读取 ApplyPatch 检查点：多个文件逐个汇总，删除的文件按整文件行数计为删除", async () => {
  const result = await readConversationFileChangesFromEvents({
    events: checkpointEvents(),
    messageIds: [MESSAGE_ID],
    readArtifact: async (snapshotRef) => {
      assert.equal(snapshotRef, SNAPSHOT_REF);
      return JSON.stringify(APPLY_PATCH_ARTIFACT);
    },
  });

  assert.equal(result.files, 3);
  const byPath = new Map(result.items.map((item) => [item.path, item]));
  assert.deepEqual(
    [byPath.get("/ws/created.txt")?.additions, byPath.get("/ws/created.txt")?.deletions],
    [2, 0],
  );
  assert.deepEqual(
    [byPath.get("/ws/update.txt")?.additions, byPath.get("/ws/update.txt")?.deletions],
    [1, 1],
  );
  assert.deepEqual(
    [byPath.get("/ws/gone.txt")?.additions, byPath.get("/ws/gone.txt")?.deletions],
    [0, 2],
  );
  assert.deepEqual(byPath.get("/ws/gone.txt")?.toolNames, ["ApplyPatch"]);
  assert.equal(result.additions, 3);
  assert.equal(result.deletions, 3);
});
