import type {
  ModelInputMessage,
  ModelMessageContent,
  ModelMessageContentBlock,
} from "@tcode/contracts";
import {
  cloneModelMessageContent,
  isRuntimeAttachmentEntry,
  isKnownSystemReminderSource,
} from "../../agent/message-history.js";
import { getSystemReminderDescriptor } from "../../system-reminder/source.js";
import { isPresentedInput } from "./provider-entry-origins.js";
import {
  isToolResultUserMessage,
  type ProjectedRuntimeMessageEntry,
} from "./provider-mid-conversation-system.js";
interface MessageMergeResult {
  messages: ModelInputMessage[];
  indexMap: number[];
}

/** 在整批工具结果后投递原生搜索成功提示，按模型能力折叠紧邻工具的 user 侧提醒。 */
export function projectToolResultReminders(
  messages: readonly ModelInputMessage[],
  entries: readonly ProjectedRuntimeMessageEntry[],
  options: { foldRemindersIntoToolResults?: boolean; loadedToolCallIds?: ReadonlySet<string> },
): MessageMergeResult {
  const result: ModelInputMessage[] = [];
  const indexMap: number[] = [];
  let pendingLoaded = 0;
  for (const [index, message] of messages.entries()) {
    const previous = result.at(-1);
    const entry = entries[index];
    const content =
      options.foldRemindersIntoToolResults &&
      previous?.role === "tool" &&
      entry &&
      isFoldableReminder(entry, message)
        ? foldIntoToolResultContent(previous.content, message.content)
        : undefined;
    if (previous && content) {
      const cacheControl = message.cacheControl ?? previous.cacheControl;
      result[result.length - 1] = {
        ...previous,
        content,
        ...(cacheControl ? { cacheControl: { ...cacheControl } } : {}),
      };
      indexMap.push(result.length - 1);
      continue;
    }
    indexMap.push(result.length);
    result.push(message);
    if (message.role !== "tool") continue;
    if (message.toolCallId && options.loadedToolCallIds?.has(message.toolCallId)) pendingLoaded++;
    // 工具结果必须连续。派生提示不写回历史，也不占用原始条目的索引。
    if (messages[index + 1]?.role === "tool") continue;
    while (pendingLoaded > 0) {
      result.push({ role: "user", content: "Tool loaded." });
      pendingLoaded--;
    }
  }
  return { messages: result, indexMap };
}

// 中途消息按 attachment 处理，同样并入；带媒体的中途消息不并入。
// MCS 降级块不经过折叠；legacy_synthetic 还承载旧后台通知与 compact 摘要，同样不折叠。
function isFoldableReminder(
  entry: ProjectedRuntimeMessageEntry,
  message: ModelInputMessage,
): boolean {
  if (message.role !== "user" || isToolResultUserMessage(message)) return false;
  if (typeof message.content !== "string" && message.content.some((b) => b.type !== "text")) {
    return false;
  }
  if (
    isRuntimeAttachmentEntry(entry) &&
    entry.metadata.source === "resume_referenced_session_context"
  ) {
    return false;
  }
  if (isRuntimeAttachmentEntry(entry)) return true;
  if (isPresentedInput(entry)) return false;
  const source = entry.metadata?.source;
  if (!isKnownSystemReminderSource(source)) return false;
  const descriptor = getSystemReminderDescriptor(source);
  return descriptor.isMeta && descriptor.channel !== "real_user";
}

function foldIntoToolResultContent(
  toolContent: ModelMessageContent,
  reminder: ModelMessageContent,
): ModelMessageContent | undefined {
  const reminderBlocks = modelContentToMergeBlocks(reminder);
  if (typeof toolContent === "string") {
    return [
      toolContent,
      ...reminderBlocks.map((block) => (block.type === "text" ? block.text : "")),
    ]
      .map((text) => text.trim())
      .filter(Boolean)
      .join("\n\n");
  }
  if (toolContent.some((block) => block.type === "tool_reference")) return undefined;
  return [...appendNewlineToLastTextBlock(toolContent), ...reminderBlocks];
}

function appendNewlineToLastTextBlock(
  content: ModelMessageContentBlock[],
): ModelMessageContentBlock[] {
  const last = content.at(-1);
  if (last?.type !== "text") return content;
  return [...content.slice(0, -1), { ...last, text: `${last.text}\n` }];
}

function modelContentToMergeBlocks(content: ModelMessageContent): ModelMessageContentBlock[] {
  return typeof content === "string"
    ? [{ type: "text", text: content }]
    : (cloneModelMessageContent(content) as ModelMessageContentBlock[]);
}
