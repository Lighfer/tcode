// context 组成修订号的唯一 owner。
// runtime 在变更点同步调用监听器；同一轮事件循环里的多次变更只让修订号加一并合并通知。
import {
  V4_NOTIFICATIONS,
  v4ConversationContextCompositionChangedSchema,
  type ContextCompositionChangedEvent,
} from "@tcode/shared/tcode-protocol-v4";
import type { AgentRuntime } from "@tcode/core";
import type { TCodeProtocolAgentServerContext } from "../server-types.js";

export class ContextCompositionRevisionTracker {
  private readonly revisions = new Map<string, number>();
  private readonly pending = new Set<string>();

  constructor(private readonly emit: (event: ContextCompositionChangedEvent) => void) {}

  /** 当前修订号；从未变化过的会话为 0。 */
  revision(sessionId: string): number {
    return this.revisions.get(sessionId) ?? 0;
  }

  markChanged(sessionId: string): void {
    if (this.pending.has(sessionId)) return;
    this.pending.add(sessionId);
    this.revisions.set(sessionId, this.revision(sessionId) + 1);
    queueMicrotask(() => {
      this.pending.delete(sessionId);
      this.emit(
        v4ConversationContextCompositionChangedSchema.parse({
          sessionId,
          revision: this.revision(sessionId),
        }),
      );
    });
  }
}

/** 每个协议 server 一份 tracker，挂在 context 上，跨会话 record 的重建存活。 */
export function getContextCompositionTracker(
  context: Pick<TCodeProtocolAgentServerContext, "contextCompositionTracker" | "notify">,
): ContextCompositionRevisionTracker {
  context.contextCompositionTracker ??= new ContextCompositionRevisionTracker((params) =>
    context.notify({ method: V4_NOTIFICATIONS.conversationContextCompositionChanged, params }),
  );
  return context.contextCompositionTracker;
}

/** 会话 record 建立时接线：runtime 的组成变更 → tracker。返回取消订阅函数。 */
export function subscribeSessionContextComposition(
  context: Pick<TCodeProtocolAgentServerContext, "contextCompositionTracker" | "notify">,
  sessionId: string,
  runtime: Partial<Pick<AgentRuntime, "subscribeContextCompositionChanged">> | undefined,
): () => void {
  if (typeof runtime?.subscribeContextCompositionChanged !== "function") return () => {};
  const tracker = getContextCompositionTracker(context);
  return runtime.subscribeContextCompositionChanged(() => tracker.markChanged(sessionId));
}
