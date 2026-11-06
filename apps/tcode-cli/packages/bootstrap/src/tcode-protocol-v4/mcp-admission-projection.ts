import type { WorkspaceMcpAdmissionUpdatedPayload } from "@tcode/contracts";
import type { ConversationDelta } from "@tcode/shared/tcode-protocol-v4";
/** 只投影提示集合；该摘要不授予MCP连接或执行权限。 */
export function projectWorkspaceMcpAdmission(
  payload: WorkspaceMcpAdmissionUpdatedPayload,
): ConversationDelta[] {
  return [
    {
      op: "state.updated",
      patch: { workspaceMcpAdmission: payload.pendingCount > 0 ? payload : null },
    },
  ];
}
