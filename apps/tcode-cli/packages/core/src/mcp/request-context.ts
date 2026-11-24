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
      ? { workspaceIdentity: context.workspaceIdentity.trim() }
      : {}),
    // 修复原因：本地会话曾一律用工作目录当 key；受管 worktree 会话的工作目录是 worktree，
    // Host 按 key 隔离的 MCP 找不到所属项目。会话 key 由协议入口给出。
    workspaceKey:
      context.workspaceKey ?? (context.workspaceIdentity?.trim() || context.workingDirectory),
    ...(context.turnId ? { turnId: context.turnId } : {}),
    clientMode: context.clientMode ?? "desktop-continuous",
    deliveryKind: context.deliveryKind ?? "desktop-continuous",
  };
}
