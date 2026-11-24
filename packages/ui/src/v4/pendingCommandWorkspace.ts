import type { SessionCreateSource } from "@tcode/shared";
import type { ComposerRecentReceipt, FullAccessRecentReceipt } from "@/lib/composerRecent.js";
import type { GroupedDraftTaskState } from "@/store/tcodeSessionStoreTypes.js";

export interface PendingCommandClientContext {
  /** 首发恢复线索保留项目草稿作用域，不能在同 cwd 的另一项目展示或消费。 */
  draftScopeId?: string;
  fullAccess?: FullAccessRecentReceipt;
  composer?: ComposerRecentReceipt & { draftId?: string; submittedText?: string };
  workspace?: {
    workspacePath: string;
    workspaceIdentity?: string;
  };
  groupedDraftTask?: GroupedDraftTaskState;
  sessionCreateSource?: SessionCreateSource;
}

interface WorkspaceScopedPendingCommand {
  clientContext?: PendingCommandClientContext;
  replay: {
    kind: "input" | "sensitiveDigest";
    type: string;
    payload?: Record<string, unknown>;
  };
}

export function resolvePendingCommandWorkspaceKey(
  entry: WorkspaceScopedPendingCommand,
): string | null {
  const workspace = entry.clientContext?.workspace;
  if (workspace) {
    return workspace.workspaceIdentity?.trim() || workspace.workspacePath;
  }
  if (entry.replay.kind !== "input" || entry.replay.type !== "createSession") {
    return null;
  }
  // 兼容升级前已落盘的 createSession 恢复线索：协议 payload 的 workspaceId
  // 本身就是发起端 workspaceKey，不能因缺少新 clientContext 而跨 workspace 展示。
  const workspaceId = entry.replay.payload?.workspaceId;
  return typeof workspaceId === "string" && workspaceId.trim() ? workspaceId.trim() : null;
}

export function isPendingCommandForWorkspace(
  entry: WorkspaceScopedPendingCommand,
  workspacePath: string,
  workspaceIdentity?: string,
  draftScopeId?: string,
): boolean {
  return (
    resolvePendingCommandWorkspaceKey(entry) === (workspaceIdentity?.trim() || workspacePath) &&
    (draftScopeId === undefined ||
      (entry.clientContext?.draftScopeId ?? "__draft__") === draftScopeId)
  );
}
