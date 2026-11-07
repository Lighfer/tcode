import assert from "node:assert/strict";
import test from "node:test";
import { buildToolCallChangeSummary } from "../src/lib/taskChangeSummary.js";
import type { TaskChatMessage, TaskChatToolCall } from "../src/lib/taskChatMessageTypes.js";
import { readRawToolCallFileSummaries } from "../src/ToolCallBlocks/fileSummaries.js";

/** 与 CLI 产出的 file_diffs 展示载荷同形：每个文件一项。 */
const FILE_DIFFS_DISPLAY = {
  kind: "file_diffs",
  files: [
    {
      filePath: "C:/ws/created.txt",
      type: "add",
      additions: 3,
      deletions: 0,
      structuredPatch: [
        { oldStart: 0, oldLines: 0, newStart: 1, newLines: 3, lines: ["+a", "+b", "+c"] },
      ],
    },
    {
      filePath: "C:/ws/changed.txt",
      type: "update",
      additions: 1,
      deletions: 1,
      structuredPatch: [
        { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ["-old", "+new"] },
      ],
    },
    {
      filePath: "C:/ws/gone.txt",
      type: "delete",
      additions: 0,
      deletions: 2,
      structuredPatch: [
        { oldStart: 1, oldLines: 2, newStart: 0, newLines: 0, lines: ["-x", "-y"] },
      ],
    },
  ],
};

function applyPatchToolCall(overrides: Partial<TaskChatToolCall> = {}): TaskChatToolCall {
  return {
    toolId: "call-apply-patch",
    toolName: "ApplyPatch",
    kind: "edit",
    title: "ApplyPatch",
    input: { patch_text: "*** Begin Patch\n*** End Patch" },
    status: "completed",
    // v4 的 toolCallRowAdapter 把 output.display 放进 raw.display。
    raw: { display: FILE_DIFFS_DISPLAY },
    ...overrides,
  };
}

function assistantMessage(toolCalls: TaskChatToolCall[]): TaskChatMessage {
  return {
    id: "assistant-1",
    role: "assistant",
    content: "",
    timestamp: 1,
    toolCalls,
  };
}

test("ApplyPatch 的 file_diffs 展示载荷让工具调用派生的变更统计包含全部文件", () => {
  const { summary } = buildToolCallChangeSummary(assistantMessage([applyPatchToolCall()]), 0);

  assert.ok(summary, "ApplyPatch 完成后，由工具调用派生的变更统计必须列出补丁里的全部文件");
  assert.equal(summary.fileCount, 3);
  assert.equal(summary.added, 4);
  assert.equal(summary.removed, 3);
  assert.deepEqual(
    summary.files.map((file) => file.path),
    ["C:/ws/changed.txt", "C:/ws/created.txt", "C:/ws/gone.txt"],
  );
});

test("失败或被拒绝的 ApplyPatch 不进入工具调用派生的变更统计", () => {
  const denied = applyPatchToolCall({ status: "denied" });

  const { summary } = buildToolCallChangeSummary(assistantMessage([denied]), 0);

  assert.equal(summary, null);
});

test("file_diffs 按变更类型给出创建、删除和编辑的动作标签", () => {
  const summaries = readRawToolCallFileSummaries(
    { display: FILE_DIFFS_DISPLAY },
    { toolName: "ApplyPatch", kind: "edit", title: "ApplyPatch" },
  );

  assert.deepEqual(
    summaries.map((item) => [item.path, item.actionLabel, item.operationKind]),
    [
      ["C:/ws/created.txt", "Created", "write"],
      ["C:/ws/changed.txt", "Edited", "update"],
      ["C:/ws/gone.txt", "Deleted", "delete"],
    ],
  );
});

test("单文件 file_diff（Write/Edit）的动作标签保持不变", () => {
  const summaries = readRawToolCallFileSummaries(
    {
      display: {
        kind: "file_diff",
        filePath: "C:/ws/one.txt",
        additions: 1,
        deletions: 0,
        structuredPatch: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: ["+a"] }],
      },
    },
    { toolName: "Write", kind: "edit", title: "Write" },
  );

  assert.deepEqual(
    summaries.map((item) => [item.actionLabel, item.operationKind]),
    [["Edited", "edit"]],
  );
});
