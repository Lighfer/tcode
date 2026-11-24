import type { Logger, McpPort } from "@tcode/contracts";
import type { McpConnectionPool, McpTelemetryTracker } from "@tcode/adapters/mcp";
import type { SqliteSessionStore } from "@tcode/adapters/storage";
import { shutdownPreparedModelTelemetry } from "@tcode/telemetry";
import { closeSessionStore } from "../app/session-store.js";
import type { NodeReplBrowserBroker } from "../app/node-repl-browser-broker.js";
import type { TCodeProcessResourceSampler } from "../process-resource-sampler.js";
import type { TCodeProtocolAgentServer } from "./server.js";

/** 进程资源按依赖阶段真实结算；唯一时间预算由外层CLI退出owner执行。 */
export async function cleanupProtocolRuntime(options: {
  logger: Logger;
  /** 保留旧装配兼容；此层不以deadline替代资源完成。 */
  deadlineAt?: number;
  server?: Pick<TCodeProtocolAgentServer, "shutdown" | "disposeProjections">;
  pluginPreparation?: { dispose(): Promise<void> | void };
  processResourceSampler?: Pick<TCodeProcessResourceSampler, "stop">;
  mcpTelemetryTracker?: Pick<McpTelemetryTracker, "stop">;
  nodeReplBrowserBroker?: Pick<NodeReplBrowserBroker, "close">;
  mcpPort?: Pick<McpPort, "close">;
  mcpConnectionPool?: Pick<McpConnectionPool, "close">;
  sessionStore?: SqliteSessionStore;
  providerRegistryRuntime?: { dispose(): unknown };
}): Promise<void> {
  const step = async (resource: string, cleanup: () => unknown | Promise<unknown>) => {
    try {
      await cleanup();
    } catch (error) {
      options.logger.warn("TCode Protocol资源关闭失败", {
        resource,
        errorType: error instanceof Error ? error.name : typeof error,
        event: "tcode_protocol.resource.shutdown.failed",
        module: "bootstrap.tcode_protocol",
      });
      throw error;
    }
  };
  const phase = async (resources: Array<[string, () => unknown | Promise<unknown>]>) => {
    const results = await Promise.allSettled(resources.map(([name, close]) => step(name, close)));
    const errors = results.flatMap((result) =>
      result.status === "rejected" ? [result.reason] : [],
    );
    if (errors.length) throw new AggregateError(errors, "协议进程资源尚未释放");
  };
  await phase([
    ["sampler", () => options.processResourceSampler?.stop()],
    ["mcp_telemetry", () => options.mcpTelemetryTracker?.stop()],
  ]);
  // Server失败说明所属工作仍可能借用共享资源，不能继续关MCP或数据库。
  await step("sessions", () => options.server?.shutdown());
  await phase([
    ["plugin_preparation", () => options.pluginPreparation?.dispose()],
    ["projections", () => options.server?.disposeProjections()],
    ["node_repl_browser_broker", () => options.nodeReplBrowserBroker?.close()],
    ["mcp", () => options.mcpPort?.close()],
    ["mcp_pool", () => options.mcpConnectionPool?.close()],
  ]);
  await phase([
    [
      "session_store",
      () => {
        if (options.sessionStore) closeSessionStore(options.sessionStore);
      },
    ],
    ["provider_registry", () => options.providerRegistryRuntime?.dispose()],
    ["telemetry", () => shutdownPreparedModelTelemetry()],
  ]);
}
