import type { RemoteTarget } from "@tcode/shared";

/**
 * 用 Main 实际连接所用的目标补全用户填写的原始目标，供身份、历史和标签使用。
 *
 * WSL 向导允许发行版与 Linux 用户留空；Main 连接前把它们解析为具体值，并登记到远程会话。
 * Host 对每次订阅都用解析后的目标重新构造工作区身份并严格比较，
 * 因此 Renderer 必须用同一份目标构造身份。SSH 与 Docker 目标没有这类留空语义，原样返回。
 *
 * 原始目标留有的值只在会话目标缺失对应字段时保留，会话目标给出的值优先。
 *
 * @param requestedTarget 用户填写或历史快照还原的原始目标
 * @param connectedTarget 远程会话登记的目标（Main 解析后的值）；尚未登记时为空
 */
export function resolveCanonicalRemoteTarget(
  requestedTarget: RemoteTarget,
  connectedTarget?: RemoteTarget | null,
): RemoteTarget {
  if (requestedTarget.kind !== "wsl" || connectedTarget?.kind !== "wsl") {
    return requestedTarget;
  }

  const distro = connectedTarget.distro?.trim() || requestedTarget.distro?.trim();
  const user = connectedTarget.user?.trim() || requestedTarget.user?.trim();

  return {
    kind: "wsl",
    ...(distro ? { distro } : {}),
    ...(user ? { user } : {}),
  };
}
