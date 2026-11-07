import assert from "node:assert/strict";
import test from "node:test";
import { parseWorkspaceCheckpointArtifact, type ToolExecutionResult } from "@tcode/contracts";
import {
  getFileMutationCheckpointCandidates,
  stringifyWorkspaceCheckpointArtifact,
} from "./rewind.js";
import { buildTurnFileChangeSummary, recordTurnFileChange } from "./turn-file-changes.js";
import type { RuntimeTurnFileChangeMap } from "../types.js";

/** 单个新增行的 hunk；检查点只需要 hunk 结构合法，不关心具体内容。 */
const ADD_HUNK = { oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: ["+x"] };

/** 与 ApplyPatch handler 产出的结果同形：新增、更新、删除、移动各一个文件。 */
function applyPatchOutput() {
  return {
    files: [
      {
        filePath: "/ws/created.txt",
        type: "add",
        structuredPatch: [ADD_HUNK],
        additions: 2,
        deletions: 0,
        originalFile: null,
        content: "hello\nworld\n",
      },
      {
        filePath: "/ws/update.txt",
        type: "update",
        structuredPatch: [ADD_HUNK],
        additions: 1,
        deletions: 1,
        originalFile: "one\ntwo\n",
        content: "one\nTWO\n",
      },
      {
        filePath: "/ws/gone.txt",
        type: "delete",
        structuredPatch: [ADD_HUNK],
        additions: 0,
        deletions: 2,
        originalFile: "bye\nbye\n",
        content: null,
      },
      {
        filePath: "/ws/from.txt",
        type: "move",
        movePath: "/ws/to.txt",
        structuredPatch: [ADD_HUNK],
        additions: 1,
        deletions: 1,
        originalFile: "alpha\nbeta\n",
        content: "alpha\nBETA\n",
      },
    ],
    structuredPatch: [ADD_HUNK],
    summary: "A /ws/created.txt\nM /ws/update.txt\nD /ws/gone.txt\nM /ws/to.txt",
  };
}

const APPLY_PATCH_RESULT = {
  toolCallId: "call_apply_patch",
  toolName: "ApplyPatch",
} as unknown as ToolExecutionResult;

test("Write 形状的结果仍然只产生一条检查点候选", () => {
  const candidates = getFileMutationCheckpointCandidates({
    type: "update",
    filePath: "notes/a.txt",
    content: "new\n",
    structuredPatch: [ADD_HUNK],
    originalFile: "old\n",
    userModified: false,
  });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]?.filePath, "notes/a.txt");
  assert.equal(candidates[0]?.originalFile, "old\n");
  assert.equal(candidates[0]?.content, "new\n");
});

test("ApplyPatch 的结果按补丁顺序展开：移动拆成源文件删除和目标文件新增", () => {
  const candidates = getFileMutationCheckpointCandidates(applyPatchOutput());

  assert.deepEqual(
    candidates.map((candidate) => [candidate.filePath, candidate.originalFile, candidate.content]),
    [
      ["/ws/created.txt", null, "hello\nworld\n"],
      ["/ws/update.txt", "one\ntwo\n", "one\nTWO\n"],
      ["/ws/gone.txt", "bye\nbye\n", null],
      ["/ws/from.txt", "alpha\nbeta\n", null],
      ["/ws/to.txt", null, "alpha\nBETA\n"],
    ],
  );
});

test("缺少变更前后内容的旧 ApplyPatch 结果和无关输出都不生成检查点", () => {
  const legacy = applyPatchOutput();
  for (const file of legacy.files) {
    delete (file as { originalFile?: unknown }).originalFile;
    delete (file as { content?: unknown }).content;
  }

  assert.deepEqual(getFileMutationCheckpointCandidates(legacy), []);
  assert.deepEqual(getFileMutationCheckpointCandidates("Patch applied successfully."), []);
  assert.deepEqual(getFileMutationCheckpointCandidates({ files: "oops" }), []);
});

test("检查点工件逐文件记录变更前后状态，删除的变更后内容为 null，且能被严格 schema 解析", () => {
  const candidates = getFileMutationCheckpointCandidates(applyPatchOutput());

  const artifact = parseWorkspaceCheckpointArtifact(
    JSON.parse(stringifyWorkspaceCheckpointArtifact(candidates, APPLY_PATCH_RESULT)),
  );

  assert.equal(artifact.toolName, "ApplyPatch");
  assert.deepEqual(
    artifact.files.map((file) => [file.path, file.existedBefore, file.beforeContent]),
    [
      ["/ws/created.txt", false, null],
      ["/ws/update.txt", true, "one\ntwo\n"],
      ["/ws/gone.txt", true, "bye\nbye\n"],
      ["/ws/from.txt", true, "alpha\nbeta\n"],
      ["/ws/to.txt", false, null],
    ],
  );
  assert.equal(artifact.files[2]?.afterContent, null, "删除的变更后内容必须显式为 null");
  assert.equal(artifact.files[0]?.afterContent, "hello\nworld\n");
});

test("按候选逐个计入回合统计：删除按整文件行数计为删除，移动算源与目标两个文件", () => {
  const changes: RuntimeTurnFileChangeMap = new Map();

  for (const candidate of getFileMutationCheckpointCandidates(applyPatchOutput())) {
    recordTurnFileChange(changes, {
      afterContent: candidate.content ?? "",
      beforeContent: candidate.originalFile,
      path: candidate.filePath,
      structuredPatch: candidate.structuredPatch,
      toolName: "ApplyPatch",
    });
  }
  const summary = buildTurnFileChangeSummary(changes);

  assert.equal(summary?.files, 5);
  const byPath = new Map(summary?.items.map((item) => [item.path, item]));
  assert.deepEqual(
    [byPath.get("/ws/created.txt")?.additions, byPath.get("/ws/created.txt")?.deletions],
    [2, 0],
  );
  assert.deepEqual(
    [byPath.get("/ws/gone.txt")?.additions, byPath.get("/ws/gone.txt")?.deletions],
    [0, 2],
  );
  assert.deepEqual(byPath.get("/ws/to.txt")?.toolNames, ["ApplyPatch"]);
});
