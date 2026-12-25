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

/** 等待同一远端工作区的在途重连结束后再判断会话归属，避免并发重复建连。 */
function waitForPendingRemoteConnection(workspaceKey: string): Promise<void> {
  if (!useRemoteWorkspaceSessionStore.getState().reconnectingWorkspaceKeys.includes(workspaceKey)) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const settle = () => {
      if (
        useRemoteWorkspaceSessionStore.getState().reconnectingWorkspaceKeys.includes(workspaceKey)
      ) {
        return;
      }
      dispose();
      resolve();
    };
    const dispose = useRemoteWorkspaceSessionStore.subscribe(settle);
    settle();
  });
}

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
 * WSL 向导允许发行版与 Linux 用户留空，Main 连接前把它们解析为具体值并登记到会话；
 * 旧记录保存的是原始目标，按它构造的身份与 Host 校验用的身份不同，之后每次订阅都会被 Host 拒绝，
 * 标签表现为没有任何响应。这里在登记完成后比较一次，不一致时明确失败并说明处理办法。
 * 只检查 WSL：SSH 与 Docker 没有这类留空解析，不引入额外判定。
 */
function assertWslIdentityMatchesRegisteredTarget(params: {
  sessionId: string;
  workspacePath: string;
  identity: string;
}): void {
  const registeredTarget = getRemoteWorkspaceSession(params.sessionId)?.target;
  if (registeredTarget?.kind !== "wsl") return;

  const expectedIdentity = buildRemoteWorkspaceIdentity(params.workspacePath, registeredTarget);
  if (expectedIdentity === params.identity) return;

  throw new Error(
    `项目所属 WSL 的连接目标记录不完整，任务身份与实际连接不一致: sessionId=${params.sessionId}, 项目身份=${params.identity}, 实际连接身份=${expectedIdentity}, workspacePath=${params.workspacePath}。请从远程历史重新连接该工作区一次以更新记录`,
  );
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
  waitForPendingConnection?(workspaceKey: string): Promise<void>;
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
  await (options.waitForPendingConnection ?? waitForPendingRemoteConnection)(identity);
  if (!isCurrent()) return null;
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
  if (!result.success || !result.sessionId) {
    throw Object.assign(new Error(result.error || "无法为项目目录准备远端连接"), {
      ...(result.errorCode ? { code: result.errorCode } : {}),
      ...(result.phase ? { phase: result.phase } : {}),
    });
  }
  const sessionId = result.sessionId;
  try {
    if (!isCurrent()) {
      await platform.disposeRemoteSession(sessionId);
      unregisterRemoteWorkspaceSession(sessionId);
      return null;
    }
    await waitForRegisteredSession(sessionId);
    if (!isCurrent()) {
      await platform.disposeRemoteSession(sessionId);
      unregisterRemoteWorkspaceSession(sessionId);
      return null;
    }
    assertWslIdentityMatchesRegisteredTarget({ sessionId, workspacePath, identity });
    bindRemoteWorkspacePath(workspacePath, sessionId);
    bindRemoteWorkspaceIdentity(identity, sessionId);
    return { workspacePath, workspaceIdentity: identity, remoteSessionId: sessionId };
  } catch (error) {
    await platform.disposeRemoteSession(sessionId).catch(() => {});
    unregisterRemoteWorkspaceSession(sessionId);
    throw error;
  }
}
