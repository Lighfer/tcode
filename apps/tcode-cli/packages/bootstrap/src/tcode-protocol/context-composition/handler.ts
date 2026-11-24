// v4/conversation/contextComposition 的 CLI 侧处理。
// existing-only：会话不在内存时回 null，不为查询冷启动或恢复会话。
import {
  v4ConversationContextCompositionParamsSchema,
  v4ConversationContextCompositionResultSchema,
  type V4ConversationContextCompositionResult,
} from "@tcode/shared/tcode-protocol-v4";
import { parseParams, type TCodeProtocolAgentServerContext } from "../server-types.js";
import { getContextCompositionTracker } from "./tracker.js";

export async function getConversationContextComposition(
  context: Pick<
    TCodeProtocolAgentServerContext,
    "contextCompositionTracker" | "notify" | "sessions"
  >,
  rawParams: unknown,
): Promise<V4ConversationContextCompositionResult> {
  const params = parseParams(v4ConversationContextCompositionParamsSchema, rawParams);
  const record = context.sessions.get(params.sessionId);
  if (!record) return { composition: null };
  const revision = getContextCompositionTracker(context).revision(params.sessionId);
  const measurement = await record.app.runtime.getContextComposition({
    ...(params.modelSelection ? { modelSelection: params.modelSelection } : {}),
    traceContext: record.traceContext,
  });
  return v4ConversationContextCompositionResultSchema.parse({
    composition: measurement ? { sessionId: params.sessionId, revision, ...measurement } : null,
  });
}
