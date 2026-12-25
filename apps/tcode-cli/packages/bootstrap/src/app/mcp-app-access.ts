import type { McpPort } from "@tcode/contracts";
/** App 仅暴露现有 MCP 连接的窄读取面，不创建或恢复失效授权。 */
export interface McpAppAccess {
  onMcpAppConnectionInvalidated(serverName: string, listener: () => void): () => void;
  getMcpAppConnectionSnapshot(serverName: string): { identity: string; generation: number } | null;
  waitForMcpAppConnection(
    serverName: string,
  ): Promise<{ identity: string; generation: number } | null>;
  reconnectMcpAppConnection(serverName: string): Promise<void>;
}
export function createMcpAppAccess(port: McpPort | undefined): McpAppAccess {
  return {
    onMcpAppConnectionInvalidated: (name, listener) =>
      port?.onAppConnectionInvalidated?.(name, listener) ?? (() => {}),
    getMcpAppConnectionSnapshot: (name) => port?.appConnectionSnapshot?.(name) ?? null,
    waitForMcpAppConnection: async (name) =>
      port?.waitForAppConnection
        ? port.waitForAppConnection(name)
        : (port?.appConnectionSnapshot?.(name) ?? null),
    reconnectMcpAppConnection: async (name) => {
      await port?.waitForServer?.(name, { reconnect: true, timeoutMs: 30_000 });
    },
  };
}
