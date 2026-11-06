import type { AgentRuntime } from "@tcode/core";
import {
  createSessionEvent,
  SessionEventType,
  type McpPort,
  type SessionId,
  type TraceContext,
} from "@tcode/contracts";
import { createWorkspaceMcpTrust } from "../workspace-mcp-trust/index.js";
import type { TCodeAppOptions } from "./types.js";

/** gate复用目标Host用户域授权；事件写入真实runtime，不保存另一份准入状态。 */
export function guardAppWorkspaceMcpPort(input: {
  rawPort?: McpPort;
  options: TCodeAppOptions;
  workingDirectory: string;
  getRuntime(): AgentRuntime | undefined;
  sessionId: SessionId;
  traceContext: TraceContext;
}): McpPort | undefined {
  const { rawPort, options, workingDirectory, sessionId, traceContext } = input;
  if (!rawPort) return undefined;
  return createWorkspaceMcpTrust({
    workingDirectory,
    workspaceIdentity: options.runtimeConfig?.memory?.workspaceIdentity,
    userConfigPath: options.userConfigPath,
    projectConfigPath: options.projectConfigPath,
    skipUserConfig: options.skipUserConfig,
    env: options.env,
    onAdmissionChanged: async (payload) => {
      const runtime = input.getRuntime();
      if (runtime)
        await runtime.appendEvent(
          createSessionEvent(SessionEventType.WorkspaceMcpAdmissionUpdated, sessionId, payload, {
            traceId: traceContext.traceId,
          }),
          traceContext,
        );
    },
  }).guard(rawPort);
}
