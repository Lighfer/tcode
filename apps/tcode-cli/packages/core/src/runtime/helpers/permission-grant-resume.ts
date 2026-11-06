import {
  PERMISSION_FULL_ACCESS_ENTRY,
  traceContextToLogContext,
  type TraceContext,
} from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import { currentPermissionGrant } from "./permission-grant-evidence.js";
import { readProjectIdentityUpgrade } from "./project-identity-mode.js";

/** 授权 receipt 在恢复时仅提供辅助标记；格式损坏不能阻断历史及执行状态恢复。 */
export async function restorePermissionGrantMarker(
  runtime: AgentRuntimeInternal,
  traceContext: TraceContext,
): Promise<void> {
  runtime.lastPermissionGrantId = undefined;
  const entries = await runtime.sessionStore?.sessionEntries?.({
    sessionID: runtime.sessionId,
    type: PERMISSION_FULL_ACCESS_ENTRY,
  });
  const lastGrant = entries?.at(-1);
  if (!lastGrant) return;
  const marker = runtime.sessionStore
    ? await readProjectIdentityUpgrade(runtime.sessionStore, runtime.sessionId)
    : undefined;
  const receipt = currentPermissionGrant({
    data: lastGrant.data,
    sessionId: runtime.sessionId,
    projectID: runtime.getProjectId(),
    mode: runtime.getMode(),
    migratedAt: marker?.migratedAt,
  });
  if (!receipt) {
    runtime.logger?.warn("恢复会话时忽略不属于当前有效授权的标记", {
      ...traceContextToLogContext(traceContext),
      event: "session.resume.permission_grant_invalid",
      module: "core.runtime",
      entryId: lastGrant.id,
      reason: "not_current_authorization",
    });
    return;
  }
  runtime.lastPermissionGrantId = receipt.interactionId;
}
