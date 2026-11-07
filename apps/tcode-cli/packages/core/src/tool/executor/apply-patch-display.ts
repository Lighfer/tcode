import {
  ApplyPatchOutputSchema,
  type FileDiffsToolResultDisplayPayload,
  type ToolResultDisplayPayload,
} from "@tcode/contracts";
import { boundDiffHunks, MAX_DISPLAY_DIFF_LINES } from "./diff-display.js";

/** 展示载荷里最多列出的文件数；超过的部分不进入载荷。 */
const MAX_APPLY_PATCH_DISPLAY_FILES = 200;

/** 所有文件合计最多保留的 diff 行数；用完后其余文件只保留增删行数。 */
const MAX_APPLY_PATCH_DISPLAY_TOTAL_LINES = 800;

/**
 * 把 ApplyPatch 的结构化结果投影成 `file_diffs` 展示载荷。
 *
 * 工具行与变更分组里的逐文件增删行数、终端已修改文件列表读这条载荷；回合末尾的汇总与撤销读工作区检查点，
 * 不读这里。
 * 输出不符合 `ApplyPatchOutputSchema` 时返回 undefined，不凭空造数据。
 * 限长规则：单文件沿用单文件展示上限，所有文件合计受总行数预算约束，预算用完后其余文件仍然列出，
 * 只保留真实的增删行数；文件数超过上限的部分不进入载荷并在顶层标记截断。
 */
export function createApplyPatchDisplay(output: unknown): ToolResultDisplayPayload | undefined {
  const parsed = ApplyPatchOutputSchema.safeParse(output);
  if (!parsed.success) return undefined;

  let remainingLines = MAX_APPLY_PATCH_DISPLAY_TOTAL_LINES;
  const files: FileDiffsToolResultDisplayPayload["files"] = parsed.data.files
    .slice(0, MAX_APPLY_PATCH_DISPLAY_FILES)
    .map((file) => {
      // 单文件上限与剩余总预算取小；预算为 0 时得到空补丁并标记截断。
      const bounded = boundDiffHunks(
        file.structuredPatch,
        Math.min(MAX_DISPLAY_DIFF_LINES, remainingLines),
      );
      remainingLines -= bounded.patch.reduce((total, hunk) => total + hunk.lines.length, 0);

      return {
        filePath: file.filePath,
        type: file.type,
        ...(file.movePath === undefined ? {} : { movePath: file.movePath }),
        additions: file.additions,
        deletions: file.deletions,
        structuredPatch: bounded.patch,
        ...(bounded.truncated ? { truncated: true } : {}),
      };
    });

  return {
    kind: "file_diffs",
    files,
    ...(parsed.data.files.length > MAX_APPLY_PATCH_DISPLAY_FILES ? { truncated: true } : {}),
  };
}
