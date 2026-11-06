import type { SessionId } from "@tcode/contracts";
import type { V4GatewayHost } from "../tcode-protocol-v4/v4-gateway.js";
import type { TCodeProtocolAgentServerContext } from "./server-types.js";
import { activateSessionForResume } from "./server-operations.js";

/** 恢复仍走原 activation；Gateway 持有 READY 水位和单飞，不在 binder 另建队列。 */
export function createPersistedSessionResumer(
  context: TCodeProtocolAgentServerContext,
): NonNullable<V4GatewayHost["resumePersistedSession"]> {
  return async (sessionId, resumeThoughtLevel, workspace, additionalDirectories, retryInitialization) => {
    const persisted = await context.deps.sessionStore?.getSession(sessionId as SessionId);
    const active = context.sessions.get(sessionId);
    // 新会话首次活动前没有SQL行；仅投影失败时仍应复用已经ready的真实物理实例。
    const liveUnpersisted = active?.app.sessionId === sessionId && !active.retiring &&
      active.app.runtime.isSessionPersisted() === false && context.sessionLifecycle?.isReady(sessionId);
    if (!persisted && !liveUnpersisted) {
      context.logger?.warn("冷恢复未找到已持久化会话", {
        activeSessionCount: context.sessions.size,
        event: "tcode_protocol.v4.resume_persisted_missing",
        module: "bootstrap.tcode_protocol",
        sessionId,
      });
      return { status: "notFound" };
    }
    const activated = await activateSessionForResume(
      context,
      {
        sessionId,
        // 持久化 path 仅是执行 cwd，attachment 的身份必须保留原传入值。
        ...(workspace ? { workspace } : {}),
        ...(resumeThoughtLevel ? { thoughtLevel: resumeThoughtLevel } : {}),
        ...(additionalDirectories !== undefined ? { additionalDirectories } : {}),
      },
      { reusePersistedMessages: true, retryInitialization },
    );
    return { status: "resumed", persistedMessages: activated.persistedMessages };
  };
}
