import {
  buildRemoteWorkspaceIdentity,
  createUuid,
  getRemoteWorkspaceHostIdentity,
  type IPlatformService,
} from "@tcode/shared";
import {
  bindRemoteWorkspaceIdentity,
  bindRemoteWorkspacePath,
  getRemoteWorkspaceSession,
  unregisterRemoteWorkspaceSession,
  useRemoteWorkspaceSessionStore,
} from "@/store/remoteWorkspaceSessionStore.js";
import type { ProjectSource } from "./contract.js";

/** 等待原连接注册事件，不轮询服务代理，也不在 Renderer 创建新的 Agent。 */
function waitForRegisteredSession(sessionId: string): Promise<void> {
  if (getRemoteWorkspaceSession(sessionId)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const dispose = useRemoteWorkspaceSessionStore.subscribe(() => {
      if (!getRemoteWorkspaceSession(sessionId)) return;
      clearTimeout(deadline);
      dispose();
      resolve();
    });
    // 延用原连接入口的注册截止时间；超时只报错回收，不用等待掩盖错误连接状态。
    const deadline = setTimeout(() => {
      dispose();
      reject(new Error("等待远端连接注册超时"));
    }, 3000);
    // 订阅建立与第一次检查之间的注册也必须接住。
    if (getRemoteWorkspaceSession(sessionId)) {
      clearTimeout(deadline);
      dispose();
      resolve();
    }
  });
}

/**
 * 新目录沿现有窗口连接入口建立独立 logical session；底层传输由既有 registry 决定是否复用。
 * 不对原 session 重新 bind，避免其它任务页和手机 attachment 被新目录换代。
 */
export async function prepareProjectWorkspaceNavigation(options: {
  source: ProjectSource;
  workspacePath: string;
  workspaceIdentity?: string;
  platform: IPlatformService;
  isCurrent(): boolean;
}): Promise<{
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
} | null> {
  const { source, workspacePath, platform, isCurrent } = options;
  if (!isCurrent()) return null;
  if (source.key === "local") {
    if (options.workspaceIdentity) throw new Error("本机项目不能使用远端任务身份");
    return { workspacePath };
  }
  const identity =
    options.workspaceIdentity?.trim() ||
    (source.target ? buildRemoteWorkspaceIdentity(workspacePath, source.target) : undefined);
  if (!identity || getRemoteWorkspaceHostIdentity(identity) !== source.key)
    throw new Error("项目任务身份与所属远端不一致");
  const current = useRemoteWorkspaceSessionStore.getState();
  const existingId = current.sessionIdByWorkspaceIdentity[identity];
  if (existingId && current.sessionsById[existingId])
    return { workspacePath, workspaceIdentity: identity, remoteSessionId: existingId };
  if (!source.target) {
    // 手机桥接使用服务器已限定的服务，不具备重连凭据，也不能自行创建桌面逻辑会话。
    if (!source.remoteSessionId) return { workspacePath, workspaceIdentity: identity };
    throw new Error("远端连接缺少目标信息");
  }
  const result = await platform.connectRemote(source.target, createUuid(), {
    workspacePath,
    workspaceIdentity: identity,
    connectTrigger: "new",
  });
  if (!result.success || !result.sessionId) throw new Error("无法为项目目录准备远端连接");
  const sessionId = result.sessionId;
  try {
    await waitForRegisteredSession(sessionId);
    if (!isCurrent()) {
      await platform.disposeRemoteSession(sessionId);
      unregisterRemoteWorkspaceSession(sessionId);
      return null;
    }
    bindRemoteWorkspacePath(workspacePath, sessionId);
    bindRemoteWorkspaceIdentity(identity, sessionId);
    return { workspacePath, workspaceIdentity: identity, remoteSessionId: sessionId };
  } catch (error) {
    await platform.disposeRemoteSession(sessionId).catch(() => {});
    unregisterRemoteWorkspaceSession(sessionId);
    throw error;
  }
}
