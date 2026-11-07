import { buildRemoteWorkspaceIdentity, type RemoteTarget } from "@tcode/shared";

/** 建立连接时解析出的会话工作区身份；`correctedFrom` 仅在调用方给出的身份被改写时出现。 */
interface ResolvedConnectWorkspaceIdentity {
  workspaceIdentity?: string;
  correctedFrom?: string;
}

/**
 * 以 Main 解析后的实际连接目标为准确定新会话的工作区身份。
 *
 * Host 的订阅校验用实际目标（WSL 的发行版与用户已由 Main 解析为具体值）重新构造身份并严格比较。
 * Renderer 按用户在向导里填写的原始目标构造身份时，发行版或用户留空会得到另一个字符串，
 * 之后每个订阅都会被 Host 拒绝。因此调用方给出身份与实际目标对应的身份不一致时，
 * 在这里改写为实际目标对应的身份，并通过 `correctedFrom` 让调用方写日志。
 *
 * 调用方未给出身份时返回空，由 Host 按同一规则自行构造。
 */
export function resolveConnectWorkspaceIdentity(params: {
  target: RemoteTarget;
  workspacePath?: string;
  workspaceIdentity?: string;
}): ResolvedConnectWorkspaceIdentity {
  const requestedIdentity = params.workspaceIdentity?.trim();
  if (!requestedIdentity) {
    return {};
  }

  // 与 Host 的默认值保持一致：未给出路径时按连接根目录构造。
  const expectedIdentity = buildRemoteWorkspaceIdentity(params.workspacePath ?? "/", params.target);
  if (requestedIdentity === expectedIdentity) {
    return { workspaceIdentity: requestedIdentity };
  }

  return { workspaceIdentity: expectedIdentity, correctedFrom: requestedIdentity };
}

/**
 * 校验并返回绑定到已建立会话的工作区身份。
 *
 * 会话已经按实际目标建立，Renderer 之后用同一身份关联标签页、任务与历史，
 * 不能在 Main 静默改写；身份与会话目标不一致时直接失败，并写明双方取值，
 * 避免 Host 在后续订阅里才抛出难以定位的校验错误。
 *
 * 未给出身份时按会话目标构造。
 *
 * @throws 给出的身份与会话目标对应的身份不一致
 */
export function resolveBindWorkspaceIdentity(params: {
  sessionId: string;
  target: RemoteTarget;
  workspacePath: string;
  workspaceIdentity?: string;
}): string {
  const expectedIdentity = buildRemoteWorkspaceIdentity(params.workspacePath, params.target);
  const requestedIdentity = params.workspaceIdentity?.trim();
  if (!requestedIdentity) {
    return expectedIdentity;
  }

  if (requestedIdentity !== expectedIdentity) {
    throw new Error(
      `远程工作区身份与连接目标不一致，无法绑定: sessionId=${params.sessionId}, workspaceIdentity=${requestedIdentity}, 当前连接对应的身份=${expectedIdentity}, workspacePath=${params.workspacePath}`,
    );
  }

  return requestedIdentity;
}
