import {
  restrictPermissionMode,
  type TurnInputIntentMetadata,
  type TraceContext,
} from "@tcode/contracts";
import { resolveExecutionState } from "@tcode/shared";
import { matchesPermissionModeSelection } from "@tcode/shared/tcode-protocol-v4";
import type { AgentRuntime } from "./agent-runtime.js";
import type { AgentRuntimeInternal } from "./internal.js";
import { applyRuntimeExecutionState, readRuntimeExecutionState } from "./execution-state.js";

/** 只有本次明确选择可扩大权限；恢复/重放标签只收紧当前owner的有效状态。 */
export async function applySubmissionPermissionMode(
  owner: AgentRuntime | AgentRuntimeInternal,
  intent:
    | {
        mode?: string;
        planEnabled?: boolean;
        permissionModeSelection?: TurnInputIntentMetadata["permissionModeSelection"];
      }
    | undefined,
  traceContext: TraceContext,
): Promise<void> {
  if (intent?.mode === undefined && intent?.planEnabled === undefined) return;
  const runtime = owner as AgentRuntimeInternal;
  const current = readRuntimeExecutionState(runtime),
    requested = resolveExecutionState(intent, current);
  const explicit = matchesPermissionModeSelection(intent);
  const state = explicit
    ? requested
    : {
        // guarded的危险操作询问不能仅按默认模式排序被历史build标签移除。
        mode:
          current.mode === "guarded"
            ? "guarded"
            : restrictPermissionMode(current.mode, requested.mode),
        planEnabled: current.planEnabled || requested.planEnabled,
      };
  await applyRuntimeExecutionState(runtime, state, {
    source: explicit ? "command" : "system",
    traceContext,
  });
}
