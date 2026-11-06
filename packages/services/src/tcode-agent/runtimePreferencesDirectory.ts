import {
  resolveWorkspaceKey,
  type TCodeSessionRequestRuntimePreferencesParams,
} from "@tcode/shared";
import type { TCodeAgentWorkspaceTarget } from "./tcodeAgent.js";

/** 反向请求只能使用当前client捕获的工作区；目录父ID不改变业务sessionId或连接归属。 */
export function resolveRuntimePreferencesDirectoryTarget(
  workspace: TCodeAgentWorkspaceTarget,
  request: TCodeSessionRequestRuntimePreferencesParams,
): TCodeAgentWorkspaceTarget & { sessionId: string } {
  const incoming = request.workspace;
  if (
    incoming &&
    (incoming.workspaceKey !== resolveWorkspaceKey(workspace) ||
      incoming.workspacePath !== workspace.workspacePath ||
      incoming.workspaceIdentity !== workspace.workspaceIdentity ||
      incoming.remoteSessionId !== workspace.remoteSessionId)
  )
    throw new Error("project.session-lineage-invalid");
  return { ...workspace, sessionId: request.directorySessionId ?? request.sessionId };
}
