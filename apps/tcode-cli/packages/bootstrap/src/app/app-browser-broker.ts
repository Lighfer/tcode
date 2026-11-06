import type { BrowserControlPort, Logger } from "@tcode/contracts";
import type { resolveAppRuntimeConfig } from "./runtime-config.js";
import {
  createNodeReplBrowserBroker,
  injectNodeReplBrowserBroker,
  type NodeReplBrowserBroker,
} from "./node-repl-browser-broker.js";

/** 仅启用Browser插件时装配会话broker；自建句柄取得后立即交App资源owner登记。 */
export function configureAppBrowserBroker(input: {
  browserControlPort?: BrowserControlPort;
  injectedBroker?: NodeReplBrowserBroker;
  browserUse?: boolean;
  runtimeConfig: ReturnType<typeof resolveAppRuntimeConfig>["runtimeConfig"];
  configuredMcpServers: ReturnType<typeof resolveAppRuntimeConfig>["configuredMcpServers"];
  logger: Logger;
  platform?: string;
  onOwned: (broker: NodeReplBrowserBroker) => void;
}) {
  const { browserControlPort, runtimeConfig } = input;
  if (
    !browserControlPort ||
    input.browserUse !== true ||
    runtimeConfig.mcp?.servers?.node_repl?.type !== "stdio"
  )
    return { configuredMcpServers: input.configuredMcpServers };
  const broker =
    input.injectedBroker ??
    createNodeReplBrowserBroker({
      browserControlPort,
      logger: input.logger,
      platform: input.platform,
    });
  const ownedBroker = input.injectedBroker ? undefined : broker;
  if (ownedBroker) input.onOwned(ownedBroker);
  runtimeConfig.mcp = {
    ...runtimeConfig.mcp,
    servers: injectNodeReplBrowserBroker(runtimeConfig.mcp.servers ?? {}, broker),
  };
  return {
    broker,
    ownedBroker,
    configuredMcpServers: injectNodeReplBrowserBroker(input.configuredMcpServers, broker),
  };
}
