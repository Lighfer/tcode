import type { DiffHunk } from "@tcode/contracts";
import { isRecord } from "./utils.js";

/** 单个文件的展示 diff 最多保留的 hunk 数。 */
export const MAX_DISPLAY_DIFF_HUNKS = 8;

/** 单个文件的展示 diff 最多保留的行数。 */
export const MAX_DISPLAY_DIFF_LINES = 160;

export function isDiffHunk(value: unknown): value is DiffHunk {
  if (!isRecord(value)) return false;
  return (
    typeof value.oldStart === "number" &&
    typeof value.oldLines === "number" &&
    typeof value.newStart === "number" &&
    typeof value.newLines === "number" &&
    Array.isArray(value.lines) &&
    value.lines.every((line) => typeof line === "string")
  );
}

/**
 * 把 diff 裁到展示上限：最多 `MAX_DISPLAY_DIFF_HUNKS` 个 hunk、`maxLines` 行（默认单文件上限）。
 * 展示载荷不经过工具结果预算，必须在进入实时事件和持久化 metadata 前限长。
 * 被裁掉任何内容时返回 `truncated: true`；`maxLines` 为 0 且 hunks 非空时返回空补丁并标记截断。
 */
export function boundDiffHunks(
  hunks: DiffHunk[],
  maxLines: number = MAX_DISPLAY_DIFF_LINES,
): { patch: DiffHunk[]; truncated: boolean } {
  const bounded: DiffHunk[] = [];
  let remainingLines = maxLines;
  let truncated = hunks.length > MAX_DISPLAY_DIFF_HUNKS;

  for (const hunk of hunks.slice(0, MAX_DISPLAY_DIFF_HUNKS)) {
    if (remainingLines <= 0) {
      truncated = true;
      break;
    }

    const lines = hunk.lines.slice(0, remainingLines);
    bounded.push({ ...hunk, lines });
    remainingLines -= lines.length;
    if (lines.length < hunk.lines.length) {
      truncated = true;
      break;
    }
  }

  return { patch: bounded, truncated };
}
