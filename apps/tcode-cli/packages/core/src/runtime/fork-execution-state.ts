import { restrictPermissionMode } from "@tcode/contracts";
import { resolveExecutionState, type ExecutionState } from "@tcode/shared";

/** 历史标签只能收紧父已验证权限，不能给新子任务制造授权来源。 */
export function resolveForkExecutionState(
  current: ExecutionState,
  historical?: { mode?: string; planEnabled?: boolean },
): ExecutionState {
  if (!historical) return { ...current };
  const previous = resolveExecutionState(historical, current);
  return {
    mode:
      current.mode === "guarded" || previous.mode === "guarded"
        ? "guarded"
        : (restrictPermissionMode(current.mode, previous.mode) as ExecutionState["mode"]),
    planEnabled: current.planEnabled || previous.planEnabled,
  };
}
