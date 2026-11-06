import { z } from "zod";
import { resolveExecutionState } from "../execution-state.js";

/** Composer 可以显式提交的 Agent mode；auto 是 Runtime 内部状态，不进入用户 Submission。 */
export const submissionModeSchema = z.enum(["build", "edit", "plan", "yolo", "guarded"]);
export type SubmissionMode = z.infer<typeof submissionModeSchema>;

/** 仅实际权限/Plan选择事件创建；恢复标签不构成新用户选择。 */
export const permissionModeSelectionSchema = z
  .object({ mode: submissionModeSchema, planEnabled: z.boolean() })
  .strict();
export type PermissionModeSelection = z.infer<typeof permissionModeSelectionSchema>;
/** 配对选择必须与同次提交的有效权限和Plan完全一致，缺席或失配只按普通标签处理。 */
export function matchesPermissionModeSelection(input: {
  mode?: string;
  planEnabled?: boolean;
  permissionModeSelection?: unknown;
}): boolean {
  const parsed = permissionModeSelectionSchema.safeParse(input.permissionModeSelection);
  if (!parsed.success || input.mode === undefined) return false;
  const actual = resolveExecutionState(input),
    selected = resolveExecutionState(parsed.data);
  return actual.mode === selected.mode && actual.planEnabled === selected.planEnabled;
}
