import type { SessionId, SessionInfo, WorkspaceId } from "@tcode/contracts";
import { parseRemoteWorkspaceIdentity } from "@tcode/shared";
import type { SessionSummary } from "@tcode/shared/tcode-protocol-v4";
import {
  isTaskListSessionType,
  TASK_LIST_SESSION_TYPES,
} from "../tcode-protocol-v4/task-list-session-membership.js";
import type { TCodeProtocolAgentServerContext } from "./server-types.js";
import { isLocalSessionDirectoryInWorkspace } from "./session-workspace-ownership.js";

function normalizeStoredTitleSource(
  source: string | undefined,
): NonNullable<SessionSummary["titleSource"]> {
  if (source === "custom") return "custom";
  if (source === "default") return "default";
  return "generated";
}

function storedSessionSummary(session: SessionInfo, workspaceId: string): SessionSummary {
  return {
    sessionId: String(session.id),
    workspaceId,
    ...(session.parentID ? { parentSessionId: String(session.parentID) } : {}),
    title: session.title ?? "",
    titleSource: normalizeStoredTitleSource(session.titleSource),
    phase: "completedSuccess" as const,
    sessionEnded: true,
    hasBackgroundWork: false,
    lastActivityAt: session.time?.updated ?? 0,
    createdAt: session.time?.created ?? 0,
  };
}

/**
 * 本地 workspace 下 cwd 位于受管 worktree 的会话：目录扫描看不到，Host 从 tasks-index
 * 精确提供 id。只读：逐个读取，校验 cwd 映射回该 workspace 目录后才返回，不改写任何存储字段。
 */
export async function loadWorktreeSessionSummariesV4(
  context: Pick<TCodeProtocolAgentServerContext, "deps" | "logger">,
  workspaceId: string,
  sessionIds: readonly string[],
): Promise<SessionSummary[]> {
  const store = context.deps.sessionStore;
  if (!store || parseRemoteWorkspaceIdentity(workspaceId)) return [];
  const summaries = await Promise.all(
    [...new Set(sessionIds)].map(async (sessionId) => {
      try {
        const session = await store.getSession(sessionId as SessionId);
        if (
          !session ||
          session.time.deleted !== undefined ||
          session.workspaceID ||
          !isTaskListSessionType(session.taskType) ||
          !(await isLocalSessionDirectoryInWorkspace(context, session, workspaceId))
        ) {
          return null;
        }
        return storedSessionSummary(session, workspaceId);
      } catch (error) {
        context.logger?.warn("sessions-index worktree summary failed", {
          error: error instanceof Error ? error.message : String(error),
          event: "tcode_protocol.v4.sessions_index_worktree_summary_failed",
          module: "bootstrap.tcode_protocol",
          sessionId,
        });
        return null;
      }
    }),
  );
  return summaries.filter((summary): summary is SessionSummary => summary !== null);
}

/**
 * 未加载会话的轻量摘要：store 元信息 -> SessionSummary。
 * 远端 sessions-index 的 workspaceId 是隔离 identity，查询必须同时带路径和 identity。
 */
export async function loadStoredSessionSummariesV4(
  context: Pick<TCodeProtocolAgentServerContext, "deps" | "logger">,
  workspaceId: string,
  legacyTaskIds?: readonly string[],
): Promise<SessionSummary[]> {
  if (!context.deps.sessionStore) return [];
  try {
    const parsedRemote = parseRemoteWorkspaceIdentity(workspaceId);
    const persistedWorkspacePath = parsedRemote?.workspacePath ?? workspaceId;
    if (
      parsedRemote &&
      legacyTaskIds &&
      legacyTaskIds.length > 0 &&
      context.deps.sessionStore.claimLegacySessionWorkspace
    ) {
      try {
        const claimedCount = await context.deps.sessionStore.claimLegacySessionWorkspace({
          sessionIDs: legacyTaskIds as SessionId[],
          directory: persistedWorkspacePath,
          workspaceID: workspaceId as WorkspaceId,
        });
        if (claimedCount > 0) {
          context.logger?.info("legacy remote sessions claimed by task-index allowlist", {
            claimedCount,
            event: "tcode_protocol.v4.sessions_index_legacy_remote_claimed",
            module: "bootstrap.tcode_protocol",
            workspaceId,
          });
        }
      } catch (error) {
        // claim 只是旧数据兼容步骤；失败后仍要读取已有完整 identity 的会话。
        context.logger?.warn("legacy remote sessions claim failed; continuing strict load", {
          error: error instanceof Error ? error.message : String(error),
          event: "tcode_protocol.v4.sessions_index_legacy_remote_claim_failed",
          module: "bootstrap.tcode_protocol",
          workspaceId,
        });
      }
    }
    const stored = await context.deps.sessionStore.listSessions({
      directory: persistedWorkspacePath,
      includeArchived: false,
      limit: 200,
      // parentID 只表达会话层级，不能作为左侧任务 membership。
      taskTypes: [...TASK_LIST_SESSION_TYPES],
      workspaceID: parsedRemote ? (workspaceId as WorkspaceId) : null,
    });
    return stored.map((session) => storedSessionSummary(session, workspaceId));
  } catch (error) {
    context.logger?.warn("sessions-index stored summaries failed", {
      error: error instanceof Error ? error.message : String(error),
      event: "tcode_protocol.v4.sessions_index_stored_failed",
      module: "bootstrap.tcode_protocol",
    });
    return [];
  }
}
