import { validateMessageAcknowledgements } from "../store/hubMessages.js";
import { validateTerminalSyncInput, type TerminalSyncInput } from "../store/terminals.js";

export const MAX_CONTROL_WAIT_MS = 10_000;

export interface ControlSyncInput {
  readonly terminal: TerminalSyncInput;
  readonly acknowledgedMessageIds: readonly string[];
  readonly waitMs: number;
}

export class ControlInputError extends Error {}

/** 整包校验在登记和确认之前完成，非法尾部字段不能导致前面的有效字段被部分写入。 */
export function parseControlSyncInput(value: unknown): ControlSyncInput {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ControlInputError("控制同步请求必须是对象");
  }
  const body = value as Record<string, unknown>;
  validateTerminalSyncInput(body.terminal);
  const acknowledgements =
    body.acknowledgedMessageIds === undefined ? [] : body.acknowledgedMessageIds;
  validateMessageAcknowledgements(acknowledgements);
  const waitMs = body.waitMs === undefined ? 0 : body.waitMs;
  if (
    typeof waitMs !== "number" ||
    !Number.isSafeInteger(waitMs) ||
    waitMs < 0 ||
    waitMs > MAX_CONTROL_WAIT_MS
  ) {
    throw new ControlInputError("控制同步等待时间应为 0 至 10000 毫秒");
  }
  return { terminal: body.terminal, acknowledgedMessageIds: acknowledgements, waitMs };
}
