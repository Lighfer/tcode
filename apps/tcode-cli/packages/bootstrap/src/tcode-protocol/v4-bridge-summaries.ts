import type { SessionId, SessionInfo, WorkspaceId } from "@tcode/contracts";
import { parseRemoteWorkspaceIdentity } from "@tcode/shared";
import type { SessionSummary } from "@tcode/shared/tcode-protocol-v4";
import {
  isTaskListSessionType,
  TASK_LIST_SESSION_TYPES,
} from "../tcode-protocol-v4/task-list-session-membership.js";
import type { TCodeProtocolAgentServerContext } from "./server-types.js";
import { isLocalSessionDirectoryInWorkspace } from "./session-workspace-ownership.js";
import { resolveStoredWorkspaceDirectories, resolveWorkspaceRefFromId } from "./workspace.js";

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
    phase:
      session.lastOutcome === "error"
        ? ("error" as const)
        : session.lastOutcome === "interrupted"
          ? ("completedInterrupted" as const)
          : ("completedSuccess" as const),
    sessionEnded: true,
    hasBackgroundWork: false,
    hasCompactWork: false,
    lastActivityAt: session.time?.updated ?? 0,
    createdAt: session.time?.created ?? 0,
  };
}

/**
 * cwd 位于受管 worktree 的会话：目录扫描看不到，Host 从 tasks-index 精确提供 id。
 * 只读：逐个读取，校验 workspace 身份一致、cwd 映射回该 workspace 目录后才返回，
 * 不改写任何存储字段。本地与远程相同：远程会话的 workspaceID 必须等于请求 identity，
 * 目录取 identity 路径在本机的执行路径。
 */
export async function loadWorktreeSessionSummariesV4(
  context: Pick<TCodeProtocolAgentServerContext, "deps" | "logger">,
  workspaceId: string,
  sessionIds: readonly string[],
): Promise<SessionSummary[]> {
  const store = context.deps.sessionStore;
  if (!store) return [];
  const remote = parseRemoteWorkspaceIdentity(workspaceId);
  if (!remote && workspaceId.startsWith("remote:")) return [];
  const directory = resolveWorkspaceRefFromId(workspaceId).workspacePath;
  const summaries = await Promise.all(
    [...new Set(sessionIds)].map(async (sessionId) => {
      try {
        const session = await store.getSession(sessionId as SessionId);
        if (
          !session ||
          session.time.deleted !== undefined ||
          (remote ? session.workspaceID !== workspaceId : Boolean(session.workspaceID)) ||
          !isTaskListSessionType(session.taskType) ||
          !(await isLocalSessionDirectoryInWorkspace(
            context,
            session,
            directory,
            remote ? workspaceId : undefined,
          ))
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
    const directories = resolveStoredWorkspaceDirectories(workspaceId);
    if (
      parsedRemote &&
      legacyTaskIds &&
      legacyTaskIds.length > 0 &&
      context.deps.sessionStore.claimLegacySessionWorkspace
    ) {
      try {
        let claimedCount = 0;
        for (const directory of directories) {
          claimedCount += await context.deps.sessionStore.claimLegacySessionWorkspace({
            sessionIDs: legacyTaskIds as SessionId[],
            directory,
            workspaceID: workspaceId as WorkspaceId,
          });
        }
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
    const batches = await Promise.all(
      directories.map((directory) =>
        context.deps.sessionStore!.listSessions({
          directory,
          includeArchived: false,
          limit: 200,
          taskTypes: [...TASK_LIST_SESSION_TYPES],
          workspaceID: parsedRemote ? (workspaceId as WorkspaceId) : null,
        }),
      ),
    );
    const stored = [...new Map(batches.flat().map((session) => [session.id, session])).values()]
      .sort((a, b) => b.time.updated - a.time.updated || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
      .slice(0, 200);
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
