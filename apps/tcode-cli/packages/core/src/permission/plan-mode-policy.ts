import {
  ENTER_PLAN_MODE_TOOL_NAME,
  EXIT_PLAN_MODE_TOOL_NAME,
  type CollaborationMode,
  type ModelToolSideEffectScope,
  type PermissionOptionsPolicy,
} from "@tcode/contracts";

interface PlanModeTransitionContext {
  toolName: string;
  mode: CollaborationMode;
  planEnabled?: boolean;
  prePlanMode?: Exclude<CollaborationMode, "plan">;
}

interface PlanModeTransitionPermission {
  behavior: "allow" | "deny";
  reason: string;
  ruleId: string;
}

interface PlanToolCapability {
  readOnly: boolean;
  destructive: boolean;
  needsApproval: boolean;
  permissionName?: string;
  allowedInPlanMode: boolean;
  /** 工具本身就是向用户发起确认的入口（ExitPlanMode、AskUserQuestion）。 */
  requiresUserInteraction?: boolean;
  sideEffectScope?: ModelToolSideEffectScope;
}

interface PlanToolPermission extends Omit<PlanModeTransitionPermission, "behavior"> {
  behavior: "allow" | "ask" | "deny";
  optionsPolicy?: PermissionOptionsPolicy;
}

/** Plan 仅收紧原模式；未返回决定时继续原模式的项目规则和审批判定。 */
export function resolvePlanToolPermission(
  mode: CollaborationMode,
  capability: PlanToolCapability,
): PlanToolPermission | undefined {
  if (capability.readOnly && !capability.destructive) {
    // 只读但需要审批的工具仍由基础模式判定，不能借进入 Plan 免掉 WebFetch/MCP 确认。
    return capability.needsApproval
      ? undefined
      : {
          behavior: "allow",
          ruleId: "mode.plan.readOnly",
          reason: "Plan mode allows read-only tool execution",
        };
  }
  // 计划流程的交互工具本身就是用户审批入口。ExitPlanMode 非只读，若落到最后的硬禁止，
  // 计划永远无法在 Plan 中提交确认；这里不返回决定，由 PermissionService 的
  // tool.userInteraction 单次询问把决定交给用户。限定 session/userInteraction 范围且非破坏性，
  // 其余写入类工具不能借 requiresUserInteraction 绕过 Plan 的硬禁止。
  if (
    capability.requiresUserInteraction &&
    !capability.destructive &&
    (capability.sideEffectScope === "session" || capability.sideEffectScope === "userInteraction")
  ) {
    return undefined;
  }
  if (capability.permissionName === "mcp" && !capability.destructive) {
    if (mode === "yolo" || mode === "guarded") return undefined;
    return {
      behavior: "ask",
      ruleId: "mode.plan.mcp",
      reason: "Plan mode requires approval for MCP tools that are not read-only",
      optionsPolicy: "no-always-allow",
    };
  }
  if (
    capability.allowedInPlanMode &&
    capability.sideEffectScope === "session" &&
    !capability.destructive &&
    !capability.needsApproval
  ) {
    return {
      behavior: "allow",
      ruleId: "mode.plan.explicitSessionCapability",
      reason: "Plan mode allows this explicit non-destructive session control action",
    };
  }
  return {
    behavior: "deny",
    ruleId: "mode.plan.nonReadOnly",
    reason: "Plan mode only allows read-only, non-destructive tools",
  };
}

export function resolvePlanModeTransitionPermission(
  context: PlanModeTransitionContext,
): PlanModeTransitionPermission | undefined {
  if (context.toolName === ENTER_PLAN_MODE_TOOL_NAME) {
    return {
      behavior: "allow",
      reason: "EnterPlanMode switches to plan mode without a permission prompt",
      ruleId: "tool.plan.enter",
    };
  }

  if (
    context.toolName === EXIT_PLAN_MODE_TOOL_NAME &&
    !(context.planEnabled ?? context.mode === "plan")
  ) {
    return {
      behavior: "deny",
      reason: "ExitPlanMode can only be used while plan mode is active",
      ruleId: "mode.plan.exitOnly",
    };
  }

  return undefined;
}
