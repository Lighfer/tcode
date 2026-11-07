import assert from "node:assert/strict";
import test from "node:test";
import { toolResultDisplayPayloadSchema, type ApplyPatchOutput } from "@tcode/contracts";
import { toolResultDisplaySchema } from "@tcode/shared/tcode-protocol-v4";
import { createToolResultDisplay } from "./result-display.js";

/** 构造一个只含新增行的单 hunk 补丁，行数可控，用来验证展示载荷的限长。 */
function addedLinesHunk(lineCount: number) {
  const lines = Array.from({ length: lineCount }, (_, index) => `+line ${index + 1}`);
  return { oldStart: 0, oldLines: 0, newStart: 1, newLines: lineCount, lines };
}

function fileChange(
  filePath: string,
  type: "add" | "update" | "delete" | "move",
  lineCount: number,
  movePath?: string,
) {
  return {
    filePath,
    type,
    ...(movePath === undefined ? {} : { movePath }),
    structuredPatch: [addedLinesHunk(lineCount)],
    additions: lineCount,
    deletions: 0,
  };
}

function applyPatchOutput(files: ApplyPatchOutput["files"]): ApplyPatchOutput {
  return {
    files,
    structuredPatch: files.flatMap((file) => file.structuredPatch),
    summary: files.map((file) => `M ${file.filePath}`).join("\n"),
  };
}

test("ApplyPatch 多文件结果产出 file_diffs 展示载荷，逐文件保留路径、类型和增删行数", () => {
  const output = applyPatchOutput([
    fileChange("C:/ws/new.txt", "add", 3),
    fileChange("C:/ws/old.txt", "update", 2),
    fileChange("C:/ws/from.txt", "move", 1, "C:/ws/to.txt"),
  ]);

  const display = createToolResultDisplay("ApplyPatch", output);

  assert.ok(
    display,
    "ApplyPatch 的结果必须有展示载荷，否则工具行和终端已修改文件列表里没有这些文件",
  );
  assert.equal(display.kind, "file_diffs");
  assert.deepEqual(
    display.kind === "file_diffs"
      ? display.files.map((file) => [file.filePath, file.type, file.additions, file.deletions])
      : [],
    [
      ["C:/ws/new.txt", "add", 3, 0],
      ["C:/ws/old.txt", "update", 2, 0],
      ["C:/ws/from.txt", "move", 1, 0],
    ],
  );
  assert.equal(
    display.kind === "file_diffs" ? display.files[2]?.movePath : undefined,
    "C:/ws/to.txt",
  );
  assert.equal(display.kind === "file_diffs" ? display.files[0]?.structuredPatch.length : -1, 1);
});

test("file_diffs 载荷同时通过 CLI contracts 与 shared 协议两侧的严格 schema", () => {
  const display = createToolResultDisplay(
    "ApplyPatch",
    applyPatchOutput([fileChange("C:/ws/a.txt", "add", 1)]),
  );

  // 两侧 schema 少一侧，display 会被静默剥掉，界面又退回没有逐文件统计的状态。
  assert.equal(toolResultDisplayPayloadSchema.safeParse(display).success, true);
  assert.equal(toolResultDisplaySchema.safeParse(display).success, true);
});

test("单个文件的 diff 沿用单文件展示的行数上限", () => {
  const display = createToolResultDisplay(
    "ApplyPatch",
    applyPatchOutput([fileChange("C:/ws/big.txt", "add", 500)]),
  );

  assert.equal(display?.kind, "file_diffs");
  const file = display?.kind === "file_diffs" ? display.files[0] : undefined;
  const patchLines = file?.structuredPatch.reduce((total, hunk) => total + hunk.lines.length, 0);
  assert.equal(patchLines, 160);
  assert.equal(file?.truncated, true);
  // 增删行数是真实值，不随展示截断变化。
  assert.equal(file?.additions, 500);
});

test("所有文件合计的 diff 行数有上限，超出后的文件只保留增删行数", () => {
  // 10 个文件各 160 行：合计 1600 行，远超 800 行的总预算。
  const files = Array.from({ length: 10 }, (_, index) =>
    fileChange(`C:/ws/f${index}.txt`, "add", 160),
  );

  const display = createToolResultDisplay("ApplyPatch", applyPatchOutput(files));

  assert.equal(display?.kind, "file_diffs");
  const shown = display?.kind === "file_diffs" ? display.files : [];
  assert.equal(shown.length, 10, "所有文件都要列出，汇总才不会少算");
  const totalPatchLines = shown.reduce(
    (total, file) => total + file.structuredPatch.reduce((sum, hunk) => sum + hunk.lines.length, 0),
    0,
  );
  assert.ok(totalPatchLines <= 800, `合计 diff 行数应不超过 800，实际 ${totalPatchLines}`);
  const last = shown[9]!;
  assert.deepEqual(last.structuredPatch, []);
  assert.equal(last.truncated, true);
  assert.equal(last.additions, 160, "被省略 diff 的文件仍带真实增行数");
});

test("文件数超过上限时只列出上限内的文件并标记整体截断", () => {
  const files = Array.from({ length: 205 }, (_, index) =>
    fileChange(`C:/ws/f${index}.txt`, "add", 1),
  );

  const display = createToolResultDisplay("ApplyPatch", applyPatchOutput(files));

  assert.equal(display?.kind, "file_diffs");
  assert.equal(display?.kind === "file_diffs" ? display.files.length : -1, 200);
  assert.equal(display?.kind === "file_diffs" ? display.truncated : undefined, true);
});

test("ApplyPatch 的输出不符合约定结构时不产出展示载荷", () => {
  assert.equal(createToolResultDisplay("ApplyPatch", "Patch applied successfully."), undefined);
  assert.equal(createToolResultDisplay("ApplyPatch", { files: "oops" }), undefined);
});
