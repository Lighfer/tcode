import type { TurnInputIntentMetadata } from "@tcode/contracts";

const QUOTE_COMMENT_GUIDANCE =
  "Each conversation_quote item with a `comment` field is a user annotation on that exact quoted text: treat the comment as the user's question or instruction about that passage. An `agent` field names the subagent that produced the quoted text.";

/** 引用只在模型边界转为材料，不能混入 canonical 用户正文或解析成控制命令。 */
export function withConversationQuotes(
  text: string,
  quotes: TurnInputIntentMetadata["conversationQuotes"],
): string {
  const parts = [text];
  if (quotes?.length)
    parts.push(`<conversation_quote>\n${JSON.stringify(quotes)}\n</conversation_quote>`);
  // 批注只是 JSON 字段时，模型容易把它当成引用原文的一部分；单独说明它是用户针对该段的要求。
  if (quotes?.some((quote) => quote.comment?.trim())) parts.push(QUOTE_COMMENT_GUIDANCE);
  return parts.filter(Boolean).join("\n\n");
}
