import type { MessagePart, MessageWithParts, TurnAttachmentMeta } from "@tcode/contracts";
import { getConversationMessageProjectionPolicy } from "@tcode/shared";

/**
 * 附件渲染：FilePart → TurnStarted 附件展示元信息（TurnAttachmentMeta）。
 * 冷订阅/fork-child 的历史附件由 transcript 反向合成——与 live 事件同一投影入口
 * （buildUserInputRow），保证冷/热路径行内容一致；来源字段只还原已持久化值。
 */
export function attachmentMetasOfMessage(parts: readonly MessagePart[]): TurnAttachmentMeta[] {
  const fileParts = parts.filter(
    (part): part is Extract<MessagePart, { type: "file" }> => part.type === "file",
  );
  return fileParts.map((part, index) => {
    const urlIsStableRef = part.url.length > 0 && !part.url.startsWith("data:");
    const basenameFromUrl = urlIsStableRef ? (part.url.split(/[\\/]/).pop() ?? "") : "";
    const metadata = part.metadata;
    // 截断事实在 resolve 时写进 part.metadata.preview，冷恢复据此与 live 的
    // turn_attachments_resolved 给出一致结果；缺省即未知。
    const truncated = metadata?.preview?.truncated === true;
    return {
      fileName: part.filename ?? (basenameFromUrl || `attachment-${index + 1}`),
      mime: part.mime,
      bytes: metadata?.sizeBytes ?? 0,
      ...(urlIsStableRef ? { ref: part.url } : {}),
      ...(metadata?.sourceKind ? { sourceKind: metadata.sourceKind } : {}),
      ...(metadata?.messageCount !== undefined ? { messageCount: metadata.messageCount } : {}),
      ...(truncated ? { truncated: true } : {}),
      ...(truncated && metadata?.preview?.totalLines !== undefined
        ? { totalLines: metadata.preview.totalLines }
        : {}),
    };
  });
}

export function forkContextOfMessage(message: MessageWithParts):
  | {
      parentSessionId: string;
      restoredFileCount?: number;
      targetCheckpointId?: string;
      targetMessageId?: string;
    }
  | undefined {
  for (const part of message.parts) {
    if (part.type === "timeline" && part.timelineType === "session_fork") {
      return {
        parentSessionId: String(part.parentSessionId),
        ...(typeof part.restoredFileCount === "number"
          ? { restoredFileCount: part.restoredFileCount }
          : {}),
        ...(part.targetCheckpointId ? { targetCheckpointId: part.targetCheckpointId } : {}),
        ...(part.targetMessageId ? { targetMessageId: String(part.targetMessageId) } : {}),
      };
    }
    const metadata = part.type === "text" ? part.metadata : undefined;
    const context = forkContextFromMetadata(metadata);
    if (context) return context;
  }
  return message.info.role === "user" ? forkContextFromMetadata(message.info.metadata) : undefined;
}

function forkContextFromMetadata(metadata: Record<string, unknown> | undefined):
  | {
      parentSessionId: string;
      restoredFileCount?: number;
      targetCheckpointId?: string;
      targetMessageId?: string;
    }
  | undefined {
  const forkContext = metadata?.forkContext;
  if (typeof forkContext !== "object" || forkContext === null || Array.isArray(forkContext)) {
    return undefined;
  }
  const context = forkContext as Record<string, unknown>;
  if (context.kind !== "session_fork" || typeof context.parentSessionId !== "string") {
    return undefined;
  }
  return {
    parentSessionId: context.parentSessionId,
    ...(typeof context.restoredFileCount === "number"
      ? { restoredFileCount: context.restoredFileCount }
      : {}),
    ...(typeof context.targetCheckpointId === "string"
      ? { targetCheckpointId: context.targetCheckpointId }
      : {}),
    ...(typeof context.targetMessageId === "string"
      ? { targetMessageId: context.targetMessageId }
      : {}),
  };
}

/** 受管 worktree 的创建结果；新建会话首轮前或 fork 分隔标记后。 */
export function worktreeCreationOfMessage(
  message: MessageWithParts,
):
  | Extract<
      MessagePart,
      { type: "timeline"; timelineType: "worktree_creation" }
    >["worktreeCreation"]
  | undefined {
  if (getConversationMessageProjectionPolicy(message) !== "timelineOnly") return undefined;
  for (const part of message.parts) {
    if (part.type === "timeline" && part.timelineType === "worktree_creation") {
      return part.worktreeCreation;
    }
  }
  return undefined;
}

export function isForkTimelineMessage(message: MessageWithParts): boolean {
  return (
    getConversationMessageProjectionPolicy(message) === "timelineOnly" &&
    forkContextOfMessage(message) !== undefined
  );
}
