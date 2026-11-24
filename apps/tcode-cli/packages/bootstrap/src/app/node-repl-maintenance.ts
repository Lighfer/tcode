import { createConfig } from "@tcode/adapters/config";
import type { McpServerConfigResolver } from "@tcode/adapters/mcp";
import type { Logger, McpServerConfig } from "@tcode/contracts";
import type { StartupTimer } from "../startup-logging.js";
import { omitMcpServers } from "../mcp-config.js";
import { createConfigCliOverrides, resolveEffectiveConfigResult } from "./app-config-options.js";
import { resolveBuiltInNodeReplMcpServers } from "./built-in-node-repl.js";
import {
  injectNodeReplBrowserBroker,
  type NodeReplBrowserBroker,
} from "./node-repl-browser-broker.js";
import { resolvePluginRuntimeFeatures } from "./plugin-runtime-features.js";
import { resolveStartupPlugins } from "./startup-marks.js";
import type { TCodeAppOptions } from "./types.js";

/** 维护只更新连接资源，沿用会话的配置作用域与既有权限来源，不热加载身份 catalog。 */
export function createNodeReplMaintenanceResolver(input: {
  options: TCodeAppOptions;
  cliStorageRoot: string;
  workingDirectory: string;
  logger: Logger;
  startupTimer: StartupTimer;
  initialBuiltInNodeRepl: McpServerConfig | undefined;
  getBrowserBroker: () => NodeReplBrowserBroker | undefined;
}): McpServerConfigResolver {
  return async ({ serverName, config }) => {
    // 维护会暂停同名用户 MCP；仅刷新原本由可信内置装配产生的连接，保留其他来源。
    if (serverName !== "node_repl" || !input.initialBuiltInNodeRepl) return config;
    const { options, workingDirectory } = input;
    const configResult = resolveEffectiveConfigResult(
      createConfig({
        env: options.env,
        projectConfigPath: options.projectConfigPath,
        workingDirectory,
        workspaceIdentity: options.runtimeConfig?.memory?.workspaceIdentity,
        skipUserConfig: options.skipUserConfig,
        userConfigPath: options.userConfigPath,
        cliOverrides: createConfigCliOverrides(options),
      }),
      options,
    );
    if (configResult.config.features.mcp === false) return undefined;
    const pluginOutcome = await resolveStartupPlugins({
      ...input,
      configResult,
      env: options.env,
    });
    const features = resolvePluginRuntimeFeatures(pluginOutcome);
    const builtIn = resolveBuiltInNodeReplMcpServers({ pluginOutcome, workingDirectory });
    const servers = omitMcpServers(
      builtIn,
      new Set(),
      new Set(features.computerUse ? ["node_repl"] : []),
    );
    // 可信宿主来自当前插件装配；不能给用户复制的 server 名或 env 补发私有凭据。
    return injectNodeReplBrowserBroker(
      servers,
      features.browserUse ? input.getBrowserBroker() : undefined,
    ).node_repl;
  };
}
