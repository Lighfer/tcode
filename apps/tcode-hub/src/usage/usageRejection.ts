import { ZodError } from "zod";
import { TERMINAL_ID_PATTERN } from "../store/terminals.js";

/** 日志里最多列出的校验失败项数与原因长度，避免畸形批次让单行日志无限变长。 */
const MAX_ISSUES = 5;
const MAX_REASON_LENGTH = 300;

function readTerminalId(body: unknown): string | null {
  if (body === null || typeof body !== "object") return null;
  const terminal = (body as { terminal?: unknown }).terminal;
  if (terminal === null || typeof terminal !== "object") return null;
  const id = (terminal as { id?: unknown }).id;
  // 只回显格式合法的 UUID：终端标识不合法时请求里的字符串不可信，不写进日志。
  return typeof id === "string" && TERMINAL_ID_PATTERN.test(id) ? id : null;
}

function describeReason(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues
      .slice(0, MAX_ISSUES)
      .map((issue) => `${issue.path.join(".") || "(根)"}：${issue.message}`)
      .join("；");
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * 用量批次被 400 拒绝时的单行日志文本，供排查「某台终端的用量不显示」。
 * 只含终端标识、出错字段路径与校验信息；不含事件内容，也不含终端凭据。
 */
export function describeUsageBatchRejection(body: unknown, error: unknown): string {
  const reason = describeReason(error).replace(/\s+/gu, " ").slice(0, MAX_REASON_LENGTH);
  return `用量批次格式不正确（终端 ${readTerminalId(body) ?? "未知"}）：${reason}`;
}
