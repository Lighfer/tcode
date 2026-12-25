import { isAbsolute, resolve } from "node:path";
import { classifyLocalSessionDirectory } from "@tcode/adapters/config";
import { resolveRemoteWorkspaceExecutionPath } from "@tcode/core";
import type { SessionId, SessionInfo, WorkspaceId } from "@tcode/contracts";
import {
  isAuxiliarySessionKind,
  parseRemoteWorkspaceIdentity,
  type TCodeWorkspaceRef,
} from "@tcode/shared";
import { projectIdFromDirectory } from "../app/paths.js";
import type { TCodeProtocolAgentServerContext } from "./server-types.js";

/** 只解释历史WSL精确路径形态；修复写入仍由原恢复入口负责。 */
export function resolveLegacyRemoteWorkspace(
  context: TCodeProtocolAgentServerContext,
  legacyWorkspaceDirectory: string,
): { workspaceIdentity: WorkspaceId; workspacePath: string } | null {
  const cwd = context.deps.cwd ?? process.cwd();
  const direct = parseRemoteWorkspaceIdentity(legacyWorkspaceDirectory);
  if (direct?.kind === "wsl" && direct.workspacePath === cwd)
    return {
      workspaceIdentity: legacyWorkspaceDirectory as WorkspaceId,
      workspacePath: direct.workspacePath,
    };
  const prefix = cwd === "/" ? "/" : `${cwd}/`;
  if (!legacyWorkspaceDirectory.startsWith(prefix)) return null;
  const identity = legacyWorkspaceDirectory.slice(prefix.length);
  const parsed = parseRemoteWorkspaceIdentity(identity);
  if (
    parsed?.kind !== "wsl" ||
    `${prefix}${identity}` !== legacyWorkspaceDirectory ||
    parsed.workspacePath !== cwd
  )
    return null;
  return { workspaceIdentity: identity as WorkspaceId, workspacePath: parsed.workspacePath };
}

/** 沿真实父链只读查找目录来源；辅助会话的执行cwd不能覆盖所属项目。 */
/**
 * 本地会话目录是否属于 workspace（worktree 归属判定）。冷恢复 / 激活校验与本地冷列表、
 * sessionsIndex/reconcile 共用这一函数，不能各写一份：
 * - 与 workspace 是同一个真实目录（含大小写差异）；
 * - cwd 是受管 worktree，严格 resolver 映射回该真实目录；
 * - cwd 是已删除的受管 worktree（文件系统无法证明），才用创建时持久化的 projectID 兜底。
 */
export async function isLocalSessionDirectoryInWorkspace(
  context: Pick<TCodeProtocolAgentServerContext, "deps">,
  session: { directory: string; projectID?: string },
  workspacePath: string,
  workspaceIdentity?: string,
): Promise<boolean> {
  if (session.directory === workspacePath) return true;
  const relation = await classifyLocalSessionDirectory({
    directory: session.directory,
    workspacePath,
    ...(context.deps.env ? { env: context.deps.env } : {}),
  });
  if (relation === "same" || relation === "worktree") return true;
  return (
    relation === "removed-worktree" &&
    session.projectID !== undefined &&
    session.projectID === projectIdFromDirectory(workspacePath, workspaceIdentity)
  );
}

async function isSameSessionWorkspacePath(
  context: TCodeProtocolAgentServerContext,
  storedPath: string,
  workspace: TCodeWorkspaceRef,
  projectID?: string,
): Promise<boolean> {
  if (
    storedPath === workspace.workspacePath ||
    (isAbsolute(storedPath) &&
      isAbsolute(workspace.workspacePath) &&
      resolve(storedPath) === resolve(workspace.workspacePath))
  )
    return true;
  // 受管 worktree 的 cwd 不等于项目 workspace（本地与远程相同）：项目目录取 workspace
  // 身份。本地 key 就是项目目录；远程 identity 中的路径由本机按执行端规则还原，
  // 无法解析的远程 identity 一律拒绝。
  const projectDirectory = workspaceProjectDirectory(workspace);
  if (!projectDirectory) return false;
  const projectIdentity =
    workspace.workspaceIdentity?.trim() ||
    (workspace.workspaceKey.startsWith("remote:") ? workspace.workspaceKey : undefined);
  return (
    (await isLocalSessionDirectoryInWorkspace(
      context,
      { directory: storedPath, ...(projectID ? { projectID } : {}) },
      projectDirectory,
      projectIdentity,
    )) &&
    (await isLocalSessionDirectoryInWorkspace(
      context,
      { directory: workspace.workspacePath, ...(projectID ? { projectID } : {}) },
      projectDirectory,
      projectIdentity,
    ))
  );
}

function workspaceProjectDirectory(workspace: TCodeWorkspaceRef): string | null {
  const identity =
    workspace.workspaceIdentity?.trim() ||
    (workspace.workspaceKey.startsWith("remote:") ? workspace.workspaceKey : "");
  if (!identity) return workspace.workspaceKey;
  const remote = parseRemoteWorkspaceIdentity(identity);
  return remote ? resolveRemoteWorkspaceExecutionPath(remote.workspacePath) : null;
}

export async function resolvePersistedDirectorySession(
  context: TCodeProtocolAgentServerContext,
  session: SessionInfo,
  workspace: TCodeWorkspaceRef,
  resolveOwner: boolean,
): Promise<SessionInfo | null> {
  const expectedKey = workspace.workspaceIdentity?.trim() || workspace.workspacePath;
  const visited = new Set<string>();
  let current: SessionInfo | null = session;
  // 本地CLI物理删除后getSession返回null；任务索引的软删除不等于删除CLI会话。
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    const directory = current.path ?? current.directory;
    const legacy =
      !current.workspaceID && current.directory === directory
        ? resolveLegacyRemoteWorkspace(context, directory)
        : null;
    const identity = current.workspaceID?.trim() || legacy?.workspaceIdentity;
    const path = legacy?.workspacePath ?? (current.path || current.directory);
    const key = identity || path;
    const auxiliary = isAuxiliarySessionKind(current.taskType);
    const samePath = await isSameSessionWorkspacePath(context, path, workspace, current.projectID);
    const sameIdentity =
      key === expectedKey || (!identity && !workspace.workspaceIdentity?.trim() && samePath);
    if (samePath && sameIdentity && (!resolveOwner || !auxiliary)) return current;
    // 显式身份冲突必须拒绝；仅旧辅助记录无身份时允许向完整父链查找。
    if (!auxiliary || !current.parentID || (identity && (!sameIdentity || !samePath))) return null;
    current = (await context.deps.sessionStore?.getSession(current.parentID)) ?? null;
  }
  return null;
}

/** 激活预检没有副作用；错误workspace不得先关闭合法实例。旧请求缺workspace沿持久记录恢复。 */
export async function validateSessionActivationWorkspace(
  context: TCodeProtocolAgentServerContext,
  sessionId: string,
  workspace?: TCodeWorkspaceRef,
): Promise<void> {
  if (!workspace) return;
  const active = context.sessions.get(sessionId);
  if (active) {
    if (
      active.workspace.workspaceKey !== workspace.workspaceKey ||
      !(await isSameSessionWorkspacePath(context, active.workspace.workspacePath, workspace)) ||
      active.workspace.workspaceIdentity !== workspace.workspaceIdentity ||
      active.workspace.remoteSessionId !== workspace.remoteSessionId
    )
      throw new Error("project.session-lineage-invalid");
    return;
  }
  const session = await context.deps.sessionStore?.getSession(sessionId as SessionId);
  if (!session || !(await resolvePersistedDirectorySession(context, session, workspace, false)))
    throw new Error("project.session-lineage-invalid");
}
