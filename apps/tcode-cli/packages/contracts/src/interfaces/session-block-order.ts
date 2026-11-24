import { isBlockIndex } from "../model/index.js";
import type { MessagePart, ReasoningPart, TextPart, ToolPart } from "./session-store.port.js";

/** 浏览器轮尾截图 tool part 的 `state.input.source`。它只用于展示，不是模型块，不带 blockIndex。 */
export const BROWSER_TURN_SCREENSHOT_SOURCE = "browser_turn_end" as const;

export function isBrowserTurnScreenshotPart(part: MessagePart): boolean {
  return part.type === "tool" && part.state?.input?.source === BROWSER_TURN_SCREENSHOT_SOURCE;
}

type AssistantBlockPart = TextPart | ReasoningPart | ToolPart;

function isBlockTypePart(part: MessagePart): part is AssistantBlockPart {
  return part.type === "reasoning" || part.type === "text" || part.type === "tool";
}

/** 是否参与 assistant 块顺序：reasoning、text、tool，浏览器轮尾截图除外。 */
export function isAssistantBlockPart(part: MessagePart): boolean {
  return isBlockTypePart(part) && !isBrowserTurnScreenshotPart(part);
}

/** 参与 assistant 块顺序的 part，保持原顺序。 */
export function assistantBlockParts(parts: readonly MessagePart[]): AssistantBlockPart[] {
  return parts.filter(isBlockTypePart).filter((part) => !isBrowserTurnScreenshotPart(part));
}

/** 有序 assistant 消息：至少有一个块 part，且所有块 part 的 blockIndex 都合法（isBlockIndex）。 */
export function hasOrderedAssistantBlocks(parts: readonly MessagePart[]): boolean {
  const blockParts = assistantBlockParts(parts);
  return blockParts.length > 0 && blockParts.every((part) => isBlockIndex(part.blockIndex));
}
