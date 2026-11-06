/** 服务端已执行的内置工具结果；客户端只展示、持久化与回放，不进入本地执行器。 */
export interface ProviderToolResultEvent {
  type: "provider_tool_result";
  toolCallId: string;
  toolName: string;
  output: unknown;
  isError: boolean;
}
