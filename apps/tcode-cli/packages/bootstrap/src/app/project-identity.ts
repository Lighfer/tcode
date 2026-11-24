import {
  ensureSessionProjectIdentity,
  projectIdFromDirectory,
  readProjectIdentityUpgrade,
  resolveWorkspaceBindingIdentity,
} from "@tcode/core";
import type { CollaborationMode, SessionId, SessionStorePort } from "@tcode/contracts";
import type { TCodeAppOptions } from "./types.js";
import {
  asInputHistoryStore,
  asLocalSettingStore,
  readProjectPermissionMode,
} from "./session-store.js";

/** Runtime装配前固定原项目归属；旧来源约束高于项目/全局默认值，真实invocation仍由原入口处理。 */
export async function prepareAppProjectIdentity(input: {
  sessionStore: SessionStorePort;
  sessionId: SessionId;
  workingDirectory: string;
  /** 受管 worktree 会话时为源仓库目录（Hook Trust identity）；缺席回落工作目录。 */
  projectDirectory?: string;
  options: TCodeAppOptions;
}) {
  const { sessionStore, sessionId, options } = input;
  const localSettingStore = asLocalSettingStore(sessionStore);
  const inputHistoryStore = options.inputHistoryStore ?? asInputHistoryStore(sessionStore);
  const workspaceIdentity = resolveWorkspaceBindingIdentity(options.runtimeConfig ?? {});
  const workspace = {
    workspacePath: options.runtimeConfig?.workspacePath ?? input.workingDirectory,
    workspaceIdentity,
    ...(!workspaceIdentity && input.projectDirectory
      ? { projectDirectory: input.projectDirectory }
      : {}),
  };
  const projectID = projectIdFromDirectory(
    workspace.projectDirectory ?? workspace.workspacePath,
    workspace.workspaceIdentity,
  );
  const persisted =
    options.resume || options.sessionId !== undefined
      ? await sessionStore.getSession(sessionId)
      : null;
  if (persisted) await ensureSessionProjectIdentity(sessionStore, persisted, workspace);
  const marker = persisted ? await readProjectIdentityUpgrade(sessionStore, sessionId) : undefined;
  const persistedMode: CollaborationMode | undefined = options.runtimeConfig?.mode
    ? undefined
    : marker
      ? "build"
      : readProjectPermissionMode(localSettingStore, projectID);
  return { projectID, persistedMode, localSettingStore, inputHistoryStore };
}
