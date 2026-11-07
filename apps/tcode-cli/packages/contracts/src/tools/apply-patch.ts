// ============================================================
// ApplyPatch Tool - Structured patch editing tool
// ============================================================

import { z } from "zod";
import type { ToolCallId, TraceId } from "../interfaces/shared.js";
import { EditDiffHunkSchema, type DiffHunk } from "./edit.js";
import { toToolJsonSchema } from "./json-schema.js";

export const ApplyPatchInputSchema = z
  .object({
    patch_text: z.string().describe("The full structured patch text to apply"),
  })
  .strict();

export type ApplyPatchInput = z.infer<typeof ApplyPatchInputSchema>;

export const ApplyPatchInputJsonSchema = toToolJsonSchema(ApplyPatchInputSchema);

export const ApplyPatchFileChangeSchema = z
  .object({
    filePath: z.string(),
    type: z.enum(["add", "update", "delete", "move"]),
    movePath: z.string().optional(),
    structuredPatch: z.array(EditDiffHunkSchema),
    additions: z.number().int().nonnegative(),
    deletions: z.number().int().nonnegative(),
    // 工作区检查点记录“变更前后内容”所需的原文，口径与 Write、Edit 的 originalFile / content 一致。
    // 可缺省：旧会话里保存的结果没有这两个字段，读取时仍要通过 schema，只是不再生成检查点。
    originalFile: z.string().nullable().optional(),
    content: z.string().nullable().optional(),
  })
  .strict();

export interface ApplyPatchFileChange {
  filePath: string;
  type: "add" | "update" | "delete" | "move";
  movePath?: string;
  structuredPatch: DiffHunk[];
  additions: number;
  deletions: number;
  /** 变更前内容（LF 规范化文本）；新增文件为 null。移动时是源文件的内容。 */
  originalFile?: string | null;
  /** 变更后内容（LF 规范化文本）；删除文件为 null。移动时是写入目标文件的内容。 */
  content?: string | null;
}

export interface ApplyPatchOutput {
  files: ApplyPatchFileChange[];
  structuredPatch: DiffHunk[];
  summary: string;
}

export const ApplyPatchOutputSchema = z
  .object({
    files: z.array(ApplyPatchFileChangeSchema),
    structuredPatch: z.array(EditDiffHunkSchema),
    summary: z.string(),
  })
  .strict();

export const ApplyPatchOutputJsonSchema = toToolJsonSchema(ApplyPatchOutputSchema);

export interface ApplyPatchToolCall {
  id: ToolCallId;
  name: "ApplyPatch";
  input: ApplyPatchInput;
  traceId: TraceId;
  startedAt: Date;
}

export interface ApplyPatchToolResult {
  toolCallId: ToolCallId;
  output: ApplyPatchOutput;
  traceId: TraceId;
  durationMs: number;
}

export const ApplyPatchErrorCode = {
  INVALID_PATCH: "apply_patch_invalid_patch",
  EMPTY_PATCH: "apply_patch_empty_patch",
  FILE_NOT_EXIST: "apply_patch_file_not_exist",
  FILE_EXISTS: "apply_patch_file_exists",
  HUNK_NOT_FOUND: "apply_patch_hunk_not_found",
  IO_ERROR: "apply_patch_io_error",
} as const;

export type ApplyPatchErrorCode = (typeof ApplyPatchErrorCode)[keyof typeof ApplyPatchErrorCode];
