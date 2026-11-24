import type { McpConnectOptions, McpServerConfig } from "@tcode/contracts";
import { createHash, randomUUID } from "node:crypto";
/** 连接池 key 的规范序列化保持原语义，排序不修改传入配置。 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .toSorted()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

/** MCP 页面来源只输出配置摘要，凭据不进入协议与日志。 */
export function createMcpAppConnectionIdentity(
  name: string,
  config: unknown,
  workingDirectory?: string,
): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, canonical(v)]),
      );
    return value;
  };
  return createHash("sha256")
    .update(
      JSON.stringify([
        process.platform,
        process.execPath,
        workingDirectory ?? "",
        name,
        canonical(config),
      ]),
    )
    .digest("hex");
}

export function resolveWorkspaceKey(connectOptions: McpConnectOptions): string | undefined {
  return (
    connectOptions.workspaceIdentity?.trim() || connectOptions.workingDirectory?.trim() || undefined
  );
}

export function connectionKey(input: {
  config: McpServerConfig;
  connectOptions: McpConnectOptions;
  leaseId: string;
  serverName: string;
}): string {
  // 默认 session isolation；只有明确声明 workspace 的无状态 server 才允许跨 session 复用。
  // 共享按工作目录分组（stdio 进程的 cwd）；会话 key 也进入分组，因为 adapter 在创建时固定 key，
  // 同一 cwd 下 key 不同的会话（例如受管 worktree 目录又被单独添加为项目）若复用连接，官方 MCP
  // 授权头会按第一个会话的 key 路由。
  const scope =
    input.config.isolation === "workspace"
      ? [
          resolveWorkspaceKey(input.connectOptions) ?? "",
          input.connectOptions.workspaceKey ?? "",
        ].join("\u0000")
      : input.leaseId;
  return [input.serverName, scope, stableStringify(input.config)].join("\u0000");
}

export interface McpConnectionContext {
  mcpConnectionId: string;
  mcpIsolation: "session" | "workspace";
  sessionId?: string;
  workspaceKey?: string;
}

export function createConnectionContext(input: {
  config: McpServerConfig;
  connectOptions: McpConnectOptions;
  sessionId?: string;
}): McpConnectionContext {
  const mcpIsolation = input.config.isolation === "workspace" ? "workspace" : "session";
  const workspaceKey = resolveWorkspaceKey(input.connectOptions);
  return {
    mcpConnectionId: randomUUID(),
    mcpIsolation,
    ...(workspaceKey ? { workspaceKey } : {}),
    ...(mcpIsolation === "session" && input.sessionId ? { sessionId: input.sessionId } : {}),
  };
}
