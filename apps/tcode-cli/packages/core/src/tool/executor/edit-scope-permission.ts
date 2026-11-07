import { findEditTargetsEscapingByLink } from "../../permission/edit-scope.js";
import type { PermissionDecisionResult } from "../../permission/service.js";
import type { ToolExecutorDeps } from "./types.js";

/** edit 模式“工作区编辑放行”的规则号，见 permission/model-review.spec.md。 */
const WORKSPACE_EDIT_RULE_ID = "mode.edit.fileEdit";

/**
 * 在权限服务按字符串判断放行工作区编辑之后，用真实路径再复核一次：
 * 目标经符号链接或目录联接实际落在工作区与附加目录之外时，把放行降回常规确认
 * （规则号 `mode.build.sideEffect`，可进入模型代审）。只处理 `mode.edit.fileEdit`，
 * 其他决定原样返回，因此不会把任何询问或拒绝升级为放行。
 */
export async function applyEditScopePermission(input: {
  deps: ToolExecutorDeps;
  decision: PermissionDecisionResult;
  executionInput: unknown;
  toolName: string;
  workingDirectory: string;
  workspaceRoot: string;
}): Promise<PermissionDecisionResult> {
  const { deps, decision } = input;
  if (decision.ruleId !== WORKSPACE_EDIT_RULE_ID) return decision;

  const escaped = await findEditTargetsEscapingByLink({
    toolName: input.toolName,
    input: input.executionInput,
    workingDirectory: input.workingDirectory,
    workspaceRoot: input.workspaceRoot,
    additionalDirectories: deps.getAdditionalDirectories?.(),
  });
  if (escaped.length === 0) return decision;

  deps.logger?.warn("编辑目标经链接或目录联接指向工作区之外，回到常规确认", {
    event: "tool.permission.edit_scope_link_escape",
    module: "core.tool.executor",
    toolName: input.toolName,
    workspaceRoot: input.workspaceRoot,
    escapedTargetCount: escaped.length,
    escapedTargets: escaped.slice(0, 3),
  });
  return {
    ...decision,
    allowed: false,
    decision: "ask",
    escalated: true,
    ruleId: "mode.build.sideEffect",
    reason: "Edit target resolves outside the workspace and additional directories through a link",
  };
}
