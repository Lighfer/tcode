import type { TCodeMessageWithParts } from "./tcode-protocol-legacy-types.js";
import { textFromTCodeMessageParts } from "./tcode-protocol-legacy-types.js";
import type { TCodeStreamEvent } from "./tcode-task-types-core.js";

export interface TCodeBackgroundTaskNotificationInfo {
  error?: string;
  outputFile?: string;
  result?: string;
  status?: string;
  summary?: string;
  taskId?: string;
}

export function parseTCodeBackgroundTaskNotificationText(
  text: string | undefined,
): { notification: TCodeBackgroundTaskNotificationInfo; toolUseId: string } | null {
  const trimmed = text?.trim();
  if (!trimmed?.startsWith("<task-notification>")) {
    return null;
  }
  const toolUseId = readTaskNotificationTag(trimmed, "tool-use-id");
  if (!toolUseId) {
    return null;
  }
  const status = readTaskNotificationTag(trimmed, "status");
  return {
    toolUseId,
    notification: {
      error: readTaskNotificationTag(trimmed, "error"),
      outputFile: readTaskNotificationTag(trimmed, "output-file"),
      result: isModelOnlyPartialResult(trimmed, status)
        ? undefined
        : readTaskNotificationTag(trimmed, "result"),
      status,
      summary: readTaskNotificationTag(trimmed, "summary"),
      taskId: readTaskNotificationTag(trimmed, "task-id"),
    },
  };
}

/**
 * 后台 Agent 失败时，通知的 `<result>` 是子代理未写完的部分报告（带 `<note>`），只供模型续接。
 * 工作流失败通知不带 `<note>`，其 `<result>` 属于正常执行结果。
 */
function isModelOnlyPartialResult(block: string, status: string | undefined): boolean {
  return status === "failed" && readTaskNotificationTag(block, "note") !== undefined;
}

export function collectTCodeBackgroundTaskNotificationsByToolUseId(
  messages: readonly TCodeMessageWithParts[],
): Map<string, TCodeBackgroundTaskNotificationInfo> {
  const notifications = new Map<string, TCodeBackgroundTaskNotificationInfo>();
  for (const message of messages) {
    if (message.info.role !== "user") {
      continue;
    }
    const parsed = parseTCodeBackgroundTaskNotificationText(
      textFromTCodeMessageParts(message.parts),
    );
    if (!parsed) {
      continue;
    }
    notifications.set(parsed.toolUseId, parsed.notification);
  }
  return notifications;
}

export function tcodeBackgroundTaskNotificationToolUpdateStatus(
  status: string | undefined,
): Extract<
  Extract<TCodeStreamEvent, { type: "tool_call_update" }>["status"],
  "completed" | "failed" | "stopped"
> {
  if (status === "failed" || status === "lost") {
    return "failed";
  }
  // task-notification 的 killed/stopped 都表示被停止，不能折成 completed。
  if (status === "stopped" || status === "killed") {
    return "stopped";
  }
  return "completed";
}

export function attachTCodeBackgroundTaskNotificationToRaw(
  raw: unknown,
  notification: TCodeBackgroundTaskNotificationInfo | undefined,
): unknown {
  if (!notification) {
    return raw;
  }
  const record = asPlainRecord(raw);
  const meta = asPlainRecord(record._meta);
  const tcode = asPlainRecord(meta.tcode);
  return {
    ...record,
    _meta: {
      ...meta,
      tcode: {
        ...tcode,
        taskNotification: notification,
      },
    },
  };
}

function readTaskNotificationTag(text: string, tag: string): string | undefined {
  const match = text.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "u"));
  const value = match?.[1]?.trim();
  return value ? decodeTaskNotificationXmlText(value) : undefined;
}

function decodeTaskNotificationXmlText(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function asPlainRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
