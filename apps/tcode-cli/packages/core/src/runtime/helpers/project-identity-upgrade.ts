import {
  CoreErrorType,
  createCoreError,
  type SessionInfo,
  type SessionStorePort,
  SESSION_ENTRY_EXECUTION_STATE,
  projectIdentityV2Schema,
} from "@tcode/contracts";
import { projectIdFromDirectory, resolveWorkspaceBindingIdentity } from "./project.js";
import { readProjectIdentityUpgrade, constrainLegacyProjectMode } from "./project-identity-mode.js";
import type { AgentRuntimeInternal } from "../internal.js";

export interface ProjectIdentityWorkspace {
  workspacePath: string;
  workspaceIdentity?: string;
  /** 受管 worktree 映射到源仓库的目录；本地模式下用于派生共享 projectID（仍要求 workspacePath 匹配 session 目录）。 */
  projectDirectory?: string;
}

function sameWorkspace(session: SessionInfo, workspace: ProjectIdentityWorkspace): boolean {
  return (
    projectIdFromDirectory(session.path ?? session.directory, session.workspaceID) ===
    projectIdFromDirectory(workspace.workspacePath, workspace.workspaceIdentity)
  );
}

/**
 * 原workspace准入后的单会话维护；独立Runtime调用仍校验绑定身份。
 * 只迁移确切行和关联输入，不认领旧项目规则；CAS失败仅接受同目标已完成的并发结果。
 */
export async function ensureSessionProjectIdentity(
  store: SessionStorePort,
  session: SessionInfo,
  workspace: ProjectIdentityWorkspace,
): Promise<SessionInfo> {
  const workspaceIdentity = workspace.workspaceIdentity?.trim() || undefined;
  const projectDirectory =
    !workspaceIdentity && workspace.projectDirectory
      ? workspace.projectDirectory
      : workspace.workspacePath;
  const projectID = projectIdFromDirectory(projectDirectory, workspaceIdentity);
  const mismatch = () =>
    createCoreError(
      CoreErrorType.SessionCorrupted,
      "会话项目身份与当前工作区不一致，无法安全恢复权限",
      {
        recoverable: true,
        context: { sessionId: session.id, reason: "session_project_identity_mismatch" },
      },
    );
  if (!sameWorkspace(session, workspace)) throw mismatch();
  if (session.projectID === projectID) {
    const marker = await readProjectIdentityUpgrade(store, session.id);
    if (marker && marker.projectID !== projectID) throw mismatch();
    return session;
  }
  if (projectIdentityV2Schema.safeParse(session.projectID).success) throw mismatch();
  if (!store.rebindSessionProjectIdentity) {
    throw createCoreError(CoreErrorType.ConfigurationError, "会话存储不支持安全升级项目身份", {
      recoverable: true,
      context: { sessionId: session.id, reason: "session_project_identity_upgrade_unavailable" },
    });
  }
  await store.rebindSessionProjectIdentity({
    sessionID: session.id,
    expectedProjectID: session.projectID,
    expectedWorkspaceID: session.workspaceID ?? null,
    expectedDirectory: session.directory,
    expectedPath: session.path ?? null,
    projectID,
  });
  const refreshed = await store.getSession(session.id);
  if (!refreshed || refreshed.projectID !== projectID || !sameWorkspace(refreshed, workspace)) {
    throw mismatch();
  }
  const marker = await readProjectIdentityUpgrade(store, session.id);
  if (marker?.projectID !== projectID) throw mismatch();
  return refreshed;
}

/** fork直接调用同样验证原父会话，不能用未水合Runtime默认值复制旧宽松权限。 */
export async function readRuntimeSessionProjectIdentity(runtime: AgentRuntimeInternal) {
  const store = runtime.sessionStore;
  const session = await store?.getSession(runtime.sessionId);
  if (!store || !session) return null;
  const owned = await ensureSessionProjectIdentity(store, session, {
    workspacePath: runtime.config.workspacePath ?? runtime.workspaceRoot,
    workspaceIdentity: resolveWorkspaceBindingIdentity(runtime.config),
    ...(runtime.config.projectDirectory
      ? { projectDirectory: runtime.config.projectDirectory }
      : {}),
  });
  if (!runtime.sessionPersisted) {
    const entries = await store.sessionEntries?.({
      sessionID: session.id,
      type: SESSION_ENTRY_EXECUTION_STATE,
    });
    await constrainLegacyProjectMode(runtime, owned, entries?.at(-1), undefined);
  }
  return owned;
}
