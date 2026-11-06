import type { McpCallToolRequest } from "@tcode/contracts";
import type { ToolExecutionContext } from "../tool/types.js";

/** MCP元数据只能由已准入工具上下文构造，模型arguments保持独立。 */
export function mcpToolRequestContext(
  context: ToolExecutionContext,
): Omit<McpCallToolRequest, "serverName" | "toolName" | "arguments"> {
  return {
    trace: {
      traceId: context.traceId,
      spanId: context.spanId,
      parentSpanId: context.parentSpanId,
      sessionId: context.sessionId,
      turnId: context.turnId,
    },
    runtimeScope: context.runtimeScope ?? "main",
    ...(context.runtimeIncarnationId ? { runtimeIncarnationId: context.runtimeIncarnationId } : {}),
    workspacePath: context.workingDirectory,
    ...(context.remoteSessionId ? { remoteSessionId: context.remoteSessionId } : {}),
    ...(context.workspaceIdentity?.trim()
      ? {
          workspaceIdentity: context.workspaceIdentity.trim(),
          workspaceKey: context.workspaceIdentity.trim(),
        }
      : { workspaceKey: context.workingDirectory }),
    ...(context.turnId ? { turnId: context.turnId } : {}),
    clientMode: context.clientMode ?? "desktop-continuous",
    deliveryKind: context.deliveryKind ?? "desktop-continuous",
  };
}
