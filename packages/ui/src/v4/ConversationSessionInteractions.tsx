import { V4InteractionDialogs, type V4InteractionDialogsProps } from "./V4InteractionDialogs.js";

/** 主区权限入口使用当前会话事实；预热草稿也必须拥有可见的审批入口。 */
export function ConversationSessionInteractions({
  sessionId,
  prewarmSessionId,
  snapshot,
  ...props
}: Omit<V4InteractionDialogsProps, "sessionId"> & {
  sessionId: string | null;
  prewarmSessionId: string | null;
}) {
  // 草稿工具请求同样会阻塞Composer；入口必须跟随已存在的预热session，而不是持久任务ID。
  const targetSessionId = sessionId ?? prewarmSessionId;
  if (!targetSessionId || snapshot?.sessionId !== targetSessionId) return null;
  return <V4InteractionDialogs {...props} sessionId={targetSessionId} snapshot={snapshot} />;
}
