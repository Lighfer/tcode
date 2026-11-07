import type { CollaborationMode, PermissionRuleset, TraceContext } from "@tcode/contracts";
import type { ToolEntry, ToolRuntimePermissionCapabilityContext } from "../types.js";
import type { ToolExecutorDeps } from "./types.js";
import {
  resolveRuntimePermissionCapability,
  resolveRuntimePermissionContext,
} from "./permission-capability.js";
import { loadProjectPermissionRuleset } from "./permission-rules-persistence.js";

/** 执行与压缩恢复共用纯静态判定；不运行Hook、模型代审、批准或执行工具。 */
export function checkStaticToolPermission(
  deps: ToolExecutorDeps,
  input: {
    context: ToolRuntimePermissionCapabilityContext & {
      workingDirectory: string;
      workspaceRoot: string;
    };
    entry: ToolEntry;
    executionInput: unknown;
    mode: CollaborationMode;
    projectRules: PermissionRuleset | null;
    toolName: string;
  },
) {
  const { context, entry, executionInput, mode } = input;
  const rulePolicy = entry.resolvePermissionRulePolicy?.(executionInput, context);
  const decision = deps.permissionService.checkPermission(
    {
      toolName: input.toolName,
      input: executionInput,
      riskLevel: entry.metadata.riskLevel,
      mode,
      planEnabled: deps.sessionModePort?.isPlanEnabled?.(),
      prePlanMode: deps.sessionModePort?.getPrePlanMode(),
      workingDirectory: context.workingDirectory,
      workspaceRoot: context.workspaceRoot,
      additionalDirectories: deps.getAdditionalDirectories?.(),
    },
    resolveRuntimePermissionCapability(entry, executionInput, context),
    input.projectRules,
    rulePolicy,
  );
  return { decision, rulePolicy };
}

/** 仅返回Read硬拒绝；当前规则读取一次，批准/Hook/事件不会因压缩探测触发。 */
export async function areReadsDeniedWithoutPrompt(
  deps: ToolExecutorDeps,
  filePaths: readonly string[],
  _traceContext: TraceContext,
): Promise<boolean[]> {
  const entry = deps.registry.get("Read");
  if (!entry) return filePaths.map(() => true);
  const mode = deps.getMode(),
    context = {
      ...resolveRuntimePermissionContext(deps),
      mode,
      workingDirectory: deps.getWorkingDirectory(),
      workspaceRoot: deps.getWorkspaceRoot(),
    };
  const projectRules = await loadProjectPermissionRuleset(deps);
  return filePaths.map(
    (filePath) =>
      checkStaticToolPermission(deps, {
        context,
        entry,
        executionInput: { file_path: filePath },
        mode,
        projectRules,
        toolName: "Read",
      }).decision.decision === "deny",
  );
}
