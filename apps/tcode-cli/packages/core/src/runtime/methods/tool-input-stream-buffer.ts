/** 工具参数流的刷新阈值按字符计，真实和 JSON 转义换行都尽早刷新。 */
export const TOOL_INPUT_STREAM_DELTA_FALLBACK_FLUSH_CHARS = 4096;

export function hasToolInputLineBreak(value: string): boolean {
  return (
    value.includes("\n") || value.includes("\r") || value.includes("\\n") || value.includes("\\r")
  );
}
