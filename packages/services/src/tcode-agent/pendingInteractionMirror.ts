// Host 反向请求镜像（pendingPermissions / pendingUserInputs）的释放判定。
//
// 镜像只用于反向请求去重与本地诊断，生命周期规则见 pendingInteractions.spec.md。
// 这里只放不依赖 service 闭包的纯判定，便于单测固定“什么时候算收口”。
import type { CommandAck, CommandEnvelope } from "@tcode/shared/tcode-protocol-v4";

/** 镜像项至少记录登记它的 client，用来阻止旧 client 清理新代请求。 */
interface MirroredInteraction {
  client: unknown;
}

/**
 * 移除镜像项，但仅当它仍属于传入的 client。
 *
 * client 重启后同名请求会由新 client 重新登记；旧 client 迟到的终态或应答不能把新代请求删掉。
 *
 * @returns 是否真的移除了镜像项
 */
export function releaseMirroredInteraction<T extends MirroredInteraction>(
  entries: Map<string, T>,
  key: string,
  client: unknown,
): boolean {
  if (entries.get(key)?.client !== client) return false;

  entries.delete(key);
  return true;
}

/**
 * 判断一条已得到 ACK 的 v4 命令是否让某个交互请求在 Host 侧收口。
 *
 * v4 会话不向 Host 投影 legacy `session/event`，镜像收不到 `permission.resolved`，
 * 只能依据 Host 自己发出的 `resolveInteraction` 命令：CLI 受理（accepted、duplicate，
 * 或 noop 表示已被先到者收口）后，该请求不会再等待应答。rejected、stale、failed
 * 说明请求仍未收口，必须保留镜像。
 *
 * @returns 收口的会话与交互 id（等同业务 requestId）；不适用或信息不全时返回 null
 */
export function resolvedInteractionOfAck(
  envelope: Pick<CommandEnvelope, "type" | "payload" | "sessionId">,
  ack: Pick<CommandAck, "status">,
): { sessionId: string; interactionId: string } | null {
  if (envelope.type !== "resolveInteraction" || !envelope.sessionId) return null;
  if (ack.status !== "accepted" && ack.status !== "duplicate" && ack.status !== "noop") {
    return null;
  }

  const interactionId = (envelope.payload as { interactionId?: unknown } | null)?.interactionId;
  if (typeof interactionId !== "string" || interactionId.length === 0) return null;

  return { sessionId: envelope.sessionId, interactionId };
}
