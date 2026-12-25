import assert from "node:assert/strict";
import test from "node:test";
import { structuredPatch } from "diff";
import type { DiffHunk } from "../deps.js";
import type { RuntimeTurnFileChangeMap } from "../types.js";
import { buildTurnFileChangeSummary, recordTurnFileChange } from "./turn-file-changes.js";

function patchHunks(path: string, before: string, after: string): DiffHunk[] {
  return structuredPatch(path, path, before, after).hunks;
}

test("连续工具写入按轮首到轮末聚合净 diff 并累计写入次数", () => {
  const changes: RuntimeTurnFileChangeMap = new Map();
  recordTurnFileChange(changes, {
    messageId: "user-1",
    path: "src/file.ts",
    toolName: "Write",
    beforeContent: "base\n",
    afterContent: "base\none\n",
    structuredPatch: patchHunks("src/file.ts", "base\n", "base\none\n"),
  });
  recordTurnFileChange(changes, {
    messageId: "user-1",
    path: "src/file.ts",
    toolName: "Edit",
    beforeContent: "base\none\n",
    afterContent: "base\none\ntwo\n",
    structuredPatch: patchHunks("src/file.ts", "base\none\n", "base\none\ntwo\n"),
  });

  const summary = buildTurnFileChangeSummary(changes, "user-1");
  assert.ok(summary);
  assert.equal(summary.files, 1);
  assert.equal(summary.additions, 2);
  assert.equal(summary.deletions, 0);
  assert.equal(summary.version, 2);
  assert.equal(summary.discontinuous, undefined);
  assert.deepEqual(summary.items[0], {
    path: "src/file.ts",
    additions: 2,
    deletions: 0,
    writeCount: 2,
    toolNames: ["Edit", "Write"],
  });
});

test("外部内容插入后标记不连续且只累计各次工具 patch", () => {
  const changes: RuntimeTurnFileChangeMap = new Map();
  for (const [beforeContent, afterContent] of [
    ["", "agent-1\n"],
    ["external\nagent-1\n", "external\nagent-1\nagent-2\n"],
  ]) {
    recordTurnFileChange(changes, {
      messageId: "user-1",
      path: "src/file.ts",
      toolName: "Edit",
      beforeContent: beforeContent!,
      afterContent: afterContent!,
      structuredPatch: patchHunks("src/file.ts", beforeContent!, afterContent!),
    });
  }

  const summary = buildTurnFileChangeSummary(changes, "user-1");
  assert.ok(summary);
  assert.equal(summary.files, 1);
  assert.equal(summary.additions, 2);
  assert.equal(summary.deletions, 0);
  assert.equal(summary.version, 2);
  assert.equal(summary.discontinuous, true);
  assert.equal(summary.items[0]?.discontinuous, true);
  assert.equal(summary.items[0]?.writeCount, 2);
});

test("删除重建保持删除状态，不同消息轮次互不合并", () => {
  const changes: RuntimeTurnFileChangeMap = new Map();
  recordTurnFileChange(changes, {
    messageId: "user-1",
    path: "src/file.ts",
    toolName: "ApplyPatch",
    beforeContent: "old\n",
    afterContent: null,
    structuredPatch: patchHunks("src/file.ts", "old\n", ""),
  });
  recordTurnFileChange(changes, {
    messageId: "user-1",
    path: "src/file.ts",
    toolName: "ApplyPatch",
    beforeContent: null,
    afterContent: "new\n",
    structuredPatch: patchHunks("src/file.ts", "", "new\n"),
  });
  recordTurnFileChange(changes, {
    messageId: "user-2",
    path: "src/other.ts",
    toolName: "Write",
    beforeContent: null,
    afterContent: "other\n",
    structuredPatch: patchHunks("src/other.ts", "", "other\n"),
  });

  const firstTurn = buildTurnFileChangeSummary(changes, "user-1");
  assert.ok(firstTurn);
  assert.equal(firstTurn.files, 1);
  assert.equal(firstTurn.additions, 1);
  assert.equal(firstTurn.deletions, 1);
  assert.equal(firstTurn.version, 2);
  assert.equal(firstTurn.discontinuous, undefined);
  assert.equal(buildTurnFileChangeSummary(changes, "user-2")?.items[0]?.path, "src/other.ts");
  assert.equal(buildTurnFileChangeSummary(changes)?.files, 2);
});

test("checkpointMissing 保留为缺口且不伪造净 diff", () => {
  const changes: RuntimeTurnFileChangeMap = new Map();
  recordTurnFileChange(changes, {
    messageId: "user-1",
    path: "src/missing.ts",
    toolName: "Edit",
    beforeContent: "before\n",
    afterContent: undefined,
    structuredPatch: patchHunks("src/missing.ts", "before\n", "after\n"),
  });
  const entry = [...changes.values()][0];
  assert.ok(entry);
  entry.checkpointMissing = true;

  const summary = buildTurnFileChangeSummary(changes, "user-1");
  assert.ok(summary);
  assert.equal(summary.files, 1);
  assert.equal(summary.additions, 1);
  assert.equal(summary.deletions, 1);
  assert.equal(summary.items[0]?.checkpointMissing, true);
  assert.equal(summary.items[0]?.writeCount, 1);
});
