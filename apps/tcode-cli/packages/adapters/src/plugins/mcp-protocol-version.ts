import type { McpServerConfigBase, McpServerRuntimeSource } from "@tcode/contracts";
import { mcpProtocolVersionSchema } from "../config/schema.js";

/**
 * 插件清单与普通配置共用协议校验。来源仍由加载器派生，协议声明不授予额外身份。
 * 所有传输共用这一组基础字段，避免 stdio 保留协议而 HTTP 或 SSE 再次丢失。
 */
export function createPluginMcpRuntimeBase(
  protocolVersion: unknown,
  source: McpServerRuntimeSource,
): Pick<McpServerConfigBase, "protocolVersion" | "source"> {
  const protocol = mcpProtocolVersionSchema.optional().safeParse(protocolVersion);
  if (!protocol.success) {
    throw new Error(
      `插件 MCP 的 protocolVersion 必须为 ${mcpProtocolVersionSchema.options.join("、")}`,
    );
  }
  return { source, ...(protocol.data === undefined ? {} : { protocolVersion: protocol.data }) };
}
