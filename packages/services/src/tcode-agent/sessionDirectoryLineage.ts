import { isAuxiliarySessionKind, resolveWorkspaceKey, type TCodeSessionInfo } from "@tcode/shared";
import { resolveSessionOwnershipWorkspace } from "./sessionOwnershipWorkspace.js";

type SessionDirectoryTarget = {
  workspacePath: string;
  workspaceIdentity?: string;
  sessionId: string;
};
type SessionDirectoryInfo = Pick<
  TCodeSessionInfo,
  "sessionId" | "sessionKind" | "parentSessionId" | "workspace"
>;
const MAX_DIRECTORY_PARENT_DEPTH = 256;

/**
 * 冷订阅前根据 Agent 持久化身份定位主任务。辅助会话没有主索引行，不能把空查询当空目录快照。
 * 查询发生在订阅前，不能放进等待 CLI 回答的反向偏好请求，否则会阻塞同一协议调用。
 */
export async function resolveSessionDirectoryTarget<T extends SessionDirectoryTarget>(
  target: T,
  readSession: (sessionId: string) => Promise<SessionDirectoryInfo | undefined>,
): Promise<T> {
  let sessionId = target.sessionId;
  const visited = new Set<string>();
  for (let depth = 0; depth < MAX_DIRECTORY_PARENT_DEPTH; depth++) {
    if (visited.has(sessionId)) throw new Error("project.session-lineage-invalid");
    visited.add(sessionId);
    const session = await readSession(sessionId);
    if (!session) {
      if (sessionId !== target.sessionId) throw new Error("project.session-lineage-invalid");
      return target;
    }
    const sessionOwnership = resolveSessionOwnershipWorkspace(session.workspace);
    if (
      session.sessionId !== sessionId ||
      sessionOwnership.workspacePath !== target.workspacePath ||
      resolveWorkspaceKey(sessionOwnership) !== resolveWorkspaceKey(target)
    ) {
      throw new Error("project.session-lineage-invalid");
    }
    if (!isAuxiliarySessionKind(session.sessionKind)) return { ...target, sessionId };
    if (!session.parentSessionId) throw new Error("project.session-lineage-invalid");
    sessionId = session.parentSessionId;
  }
  // 限制异常历史的查询规模，避免损坏父链占满同一 CLI 的串行请求通道。
  throw new Error("project.session-lineage-invalid");
}
