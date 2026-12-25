import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { V4ConversationFileChangesResult } from "@tcode/shared/tcode-protocol-v4";
import { openCodeViewerSidePane } from "../src/lib/workspaceSidePane.js";
import { buildConversationTurnReviewSource } from "../src/messageChangeSummaryPreview.js";

const ITEMS: V4ConversationFileChangesResult["items"] = [
  {
    path: "src/a.ts",
    additions: 2,
    deletions: 1,
    writeCount: 1,
    toolNames: ["Edit"],
    patches: [
      {
        oldStart: 1,
        oldLines: 1,
        newStart: 1,
        newLines: 2,
        lines: ["-old", "+new", "+line"],
      },
    ],
  },
  {
    path: "src/b.ts",
    additions: 0,
    deletions: 0,
    writeCount: 0,
    toolNames: [],
    patches: [],
  },
];

test("查看全部变更生成包含全量 items 的本地 agent-turn-review 来源并透传身份", () => {
  const source = buildConversationTurnReviewSource({
    sessionId: "session-1",
    messageId: "message-1",
    title: "审查",
    items: ITEMS,
    workspacePath: "C:/repo",
    workspaceIdentity: "remote:ssh:dev:C:/repo",
    workspaceRemoteSessionId: "remote-session-1",
  });
  assert.ok(source);
  assert.equal(source.type, "agent-turn-review");
  assert.equal(source.title, "审查");
  assert.equal(source.sessionId, "session-1");
  assert.equal(source.messageId, "message-1");
  assert.equal(source.workspacePath, "C:/repo");
  assert.equal(source.workspaceIdentity, "remote:ssh:dev:C:/repo");
  assert.equal(source.workspaceRemoteSessionId, "remote-session-1");
  assert.equal(source.items.length, 2);
  assert.deepEqual(source.items, [
    {
      path: "src/a.ts",
      patch: "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n-old\n+new\n+line",
      additions: 2,
      deletions: 1,
    },
    { path: "src/b.ts", patch: "", additions: 0, deletions: 0 },
  ]);

  const sidePane = openCodeViewerSidePane(null, source, "parent-task");
  assert.equal(sidePane?.activeTabId, "git");
  assert.equal(sidePane?.tabs.length, 1);
  assert.equal(sidePane?.tabs[0]?.type, "git");
  assert.equal((sidePane?.tabs[0] as { reviewSource?: unknown } | undefined)?.reviewSource, source);
  assert.equal(sidePane?.tabs[0]?.ownerTaskId, "parent-task");
});

test("没有会话/消息身份或没有可审阅 patch 时不生成查看全部来源", () => {
  const base = {
    sessionId: "session-1",
    messageId: "message-1",
    title: "审查",
    items: ITEMS,
    workspacePath: "C:/repo",
  };
  assert.equal(buildConversationTurnReviewSource({ ...base, sessionId: null }), null);
  assert.equal(buildConversationTurnReviewSource({ ...base, messageId: undefined }), null);
  assert.equal(
    buildConversationTurnReviewSource({
      ...base,
      items: ITEMS.map((item) => ({ ...item, patches: [] })),
    }),
    null,
  );
});

test("状态卡片视图接线保留查看全部按钮、阻止冒泡并沿用现有 i18n key", async () => {
  const source = await readFile(
    new URL("../src/v4/ConversationFileSummaryPanel.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /data-testid="status-git-view-all"/u);
  assert.match(source, /event\.stopPropagation\(\)/u);
  assert.match(source, /buildConversationTurnReviewSource\(/u);
  assert.match(source, /id:\s*"chat\.statusPanel\.viewAllChanges"/u);
  assert.match(source, /id:\s*"sidePane\.review"/u);
});
