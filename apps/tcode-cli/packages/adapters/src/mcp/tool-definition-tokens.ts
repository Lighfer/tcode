import { estimateTokens } from "@tcode/shared";
import { resolveMcpToolVisibility, type McpToolDescriptor } from "@tcode/contracts";

/**
 * 估算一个 MCP 服务器暴露给模型的工具定义体量（token）。
 *
 * 只统计对模型可见的工具：仅供应用界面调用的工具不会进入模型请求，计入会高估。
 * 每个工具取名称、描述与入参 Schema 的 JSON 文本，用与上下文用量统计相同的估算器累加。
 * 结果是粗略估算，不等同于模型供应商的实际计数，只用于设置页的体量提示。
 */
export function estimateMcpToolDefinitionTokens(tools: readonly McpToolDescriptor[]): number {
  let total = 0;

  for (const tool of tools) {
    if (!resolveMcpToolVisibility(tool).includes("model")) {
      continue;
    }

    total += estimateTokens(
      JSON.stringify({
        name: tool.toolName,
        description: tool.description ?? "",
        inputSchema: tool.inputSchema,
      }),
    );
  }

  return total;
}
