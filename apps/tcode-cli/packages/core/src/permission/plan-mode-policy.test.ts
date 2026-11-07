import assert from "node:assert/strict";
import test from "node:test";
import type { CollaborationMode } from "@tcode/contracts";
import { resolvePlanToolPermission } from "./plan-mode-policy.js";
import { PermissionService, type PermissionToolCapability } from "./service.js";

// ExitPlanMode 的工具声明：非只读、非破坏性、副作用范围 session、需要用户交互与审批。
const EXIT_PLAN_MODE_CAPABILITY: PermissionToolCapability = {
  readOnly: false,
  destructive: false,
  requiresUserInteraction: true,
  sideEffectScope: "session",
  riskLevel: "low",
  needsApproval: true,
};

// AskUserQuestion 的工具声明：只读、需要用户交互与审批。
const ASK_USER_QUESTION_CAPABILITY: PermissionToolCapability = {
  readOnly: true,
  destructive: false,
  requiresUserInteraction: true,
  sideEffectScope: "userInteraction",
  riskLevel: "low",
  needsApproval: true,
};

const WRITE_CAPABILITY: PermissionToolCapability = {
  readOnly: false,
  destructive: false,
  sideEffectScope: "workspace",
  riskLevel: "medium",
  needsApproval: true,
};

const BASE_MODES: CollaborationMode[] = ["build", "edit", "guarded", "yolo"];

test("Plan 对计划流程的用户交互工具不返回决定，交给后续用户确认", () => {
  for (const mode of ["plan", ...BASE_MODES] as CollaborationMode[]) {
    const decision = resolvePlanToolPermission(mode, {
      readOnly: false,
      destructive: false,
      needsApproval: true,
      allowedInPlanMode: false,
      requiresUserInteraction: true,
      sideEffectScope: "session",
    });
    assert.equal(decision, undefined, `mode=${mode} 不应由 Plan 直接拒绝`);
  }
});

test("声明为破坏性或 workspace 副作用的交互工具仍被 Plan 拒绝", () => {
  const destructive = resolvePlanToolPermission("build", {
    readOnly: false,
    destructive: true,
    needsApproval: true,
    allowedInPlanMode: false,
    requiresUserInteraction: true,
    sideEffectScope: "session",
  });
  assert.equal(destructive?.behavior, "deny");
  assert.equal(destructive?.ruleId, "mode.plan.nonReadOnly");

  const workspaceScope = resolvePlanToolPermission("build", {
    readOnly: false,
    destructive: false,
    needsApproval: true,
    allowedInPlanMode: false,
    requiresUserInteraction: true,
    sideEffectScope: "workspace",
  });
  assert.equal(workspaceScope?.behavior, "deny");
  assert.equal(workspaceScope?.ruleId, "mode.plan.nonReadOnly");
});

test("Plan 中 ExitPlanMode 进入单次用户确认，选项不含持久允许", () => {
  const service = new PermissionService();
  for (const mode of ["plan", ...BASE_MODES] as CollaborationMode[]) {
    const result = service.checkPermission(
      {
        toolName: "ExitPlanMode",
        input: { plan: "# 计划" },
        riskLevel: "low",
        mode,
        planEnabled: true,
      },
      EXIT_PLAN_MODE_CAPABILITY,
    );
    assert.equal(result.decision, "ask", `mode=${mode} 应进入用户确认`);
    assert.equal(result.ruleId, "tool.userInteraction", `mode=${mode} 应由交互确认承担`);
    assert.equal(result.optionsPolicy, "no-always-allow", `mode=${mode} 不提供持久允许`);
  }
});

test("Plan 中 AskUserQuestion 保持用户确认", () => {
  const service = new PermissionService();
  const result = service.checkPermission(
    {
      toolName: "AskUserQuestion",
      input: { questions: [] },
      riskLevel: "low",
      mode: "plan",
    },
    ASK_USER_QUESTION_CAPABILITY,
  );
  assert.equal(result.decision, "ask");
  assert.equal(result.ruleId, "tool.userInteraction");
});

test("Plan 中普通写工具仍被硬禁止，ExitPlanMode 未处于 Plan 时仍被拒绝", () => {
  const service = new PermissionService();

  const write = service.checkPermission(
    {
      toolName: "Write",
      input: { file_path: "a.txt", content: "x" },
      riskLevel: "medium",
      mode: "build",
      planEnabled: true,
    },
    WRITE_CAPABILITY,
  );
  assert.equal(write.decision, "deny");
  assert.equal(write.ruleId, "mode.plan.nonReadOnly");

  const exitOutsidePlan = service.checkPermission(
    {
      toolName: "ExitPlanMode",
      input: { plan: "# 计划" },
      riskLevel: "low",
      mode: "build",
      planEnabled: false,
    },
    EXIT_PLAN_MODE_CAPABILITY,
  );
  assert.equal(exitOutsidePlan.decision, "deny");
  assert.equal(exitOutsidePlan.ruleId, "mode.plan.exitOnly");
});
