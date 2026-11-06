import {
  CoreErrorType,
  createCoreError,
  PROJECT_IDENTITY_UPGRADE_ENTRY,
  PERMISSION_FULL_ACCESS_ENTRY,
  executionModeCommandReceiptSchema,
  projectIdentityUpgradeSchema,
  type SessionEntryInfo,
  type SessionInfo,
  type SessionId,
  type SessionStorePort,
} from "@tcode/contracts";
import { resolveExecutionState } from "@tcode/shared";
import type { AgentRuntimeInternal } from "../internal.js";
import { currentPermissionGrant } from "./permission-grant-evidence.js";

/** 只读取单次迁移来源事实；损坏来源不能解除权限约束。 */
export async function readProjectIdentityUpgrade(store: SessionStorePort, sessionId: SessionId) {
  const entries = await store.sessionEntries?.({
    sessionID: sessionId,
    type: PROJECT_IDENTITY_UPGRADE_ENTRY,
  });
  const marker = entries?.at(-1);
  if (!marker) return undefined;
  const parsed = projectIdentityUpgradeSchema.safeParse(marker.data);
  if (!parsed.success || marker.sessionID !== sessionId) {
    throw createCoreError(CoreErrorType.SessionCorrupted, "项目身份迁移来源记录无效", {
      recoverable: true,
      context: { sessionId, reason: "session_project_identity_marker_invalid" },
    });
  }
  return parsed.data;
}

/** 旧初始mode无法证明来自用户选择；只接受同一新项目、同一会话、同一有效mode的原命令事实。 */
export async function constrainLegacyProjectMode(
  runtime: AgentRuntimeInternal,
  session: SessionInfo,
  executionEntry: SessionEntryInfo | undefined,
  modeOverride: string | undefined,
): Promise<void> {
  if (!runtime.sessionStore || modeOverride !== undefined) return;
  const marker = await readProjectIdentityUpgrade(runtime.sessionStore, session.id);
  if (!marker) return;
  if (marker.projectID !== session.projectID || marker.projectID !== runtime.getProjectId()) {
    throw createCoreError(CoreErrorType.SessionCorrupted, "项目身份迁移记录与会话归属不一致", {
      recoverable: true,
      context: { sessionId: session.id, reason: "session_project_identity_marker_mismatch" },
    });
  }
  const state = resolveExecutionState(runtime.config);
  const data = executionEntry?.data as { commandReceipt?: unknown } | undefined;
  const receipt = executionModeCommandReceiptSchema.safeParse(data?.commandReceipt);
  const priorData = marker.executionStateBoundary?.data as
    | { commandReceipt?: { event?: { id?: string } } }
    | undefined;
  if (
    receipt.success &&
    receipt.data.projectID === marker.projectID &&
    receipt.data.event.sessionId === session.id &&
    receipt.data.event.payload.mode === state.mode &&
    receipt.data.event.timestamp.getTime() >= marker.migratedAt &&
    receipt.data.event.id !== priorData?.commandReceipt?.event?.id
  )
    return;
  const grants = await runtime.sessionStore.sessionEntries?.({
    sessionID: session.id,
    type: PERMISSION_FULL_ACCESS_ENTRY,
  });
  if (
    currentPermissionGrant({
      data: grants?.at(-1)?.data,
      sessionId: session.id,
      projectID: marker.projectID,
      mode: state.mode,
      migratedAt: marker.migratedAt,
    })
  )
    return;
  runtime.config.mode = state.mode === "guarded" ? "guarded" : "build";
  // 计划约束只能保留或收紧；旧宽松mode不构成解除Plan的理由。
  runtime.config.planEnabled = state.planEnabled || session.permission?.mode === "plan";
}
