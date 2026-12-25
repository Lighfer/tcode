import { createOfficialPluginPreparation } from "./app/bundled-plugins.js";
import { resolveProtocolRuntimeSurface } from "./app/runtime-surface.js";
import { resolveMcpNodeFallbackProvider } from "./app/mcp-node-fallback.js";
import { createSharedTCodeCredentialStore } from "@tcode/adapters/auth";
import {
  tcodeProtocolNotifications,
  type TCodeMcpResourceSample,
  type TCodeMcpTelemetryEvent,
} from "@tcode/shared";
import { getCliStorageRoot, getPluginStorageRoot } from "./app/paths.js";
import { createConfig, resolvePath } from "@tcode/adapters/config";
import type { McpElicitationPort, McpNotificationPort } from "@tcode/contracts";
import { createNodeModelSelectionFacade } from "@tcode/provider-node";
import { createNodeLoggerFactory } from "@tcode/adapters/logging";
import {
  createMcpAdapterConnectionPool,
  createInMemoryMcpToolCatalog,
  createMcpConfigSourceRegistry,
  createMcpTelemetryTracker,
  type McpConfigSourceRegistry,
  type McpConnectionPool,
  type McpTelemetryTracker,
} from "@tcode/adapters/mcp";
import {
  createSkillCatalogSourceRegistry,
  type SkillCatalogSourceRegistry,
} from "@tcode/adapters/skills/catalog";
import type { SqliteSessionStore } from "@tcode/adapters/storage";
import { traceContextToLogContext, createRootTraceContext } from "@tcode/contracts";
import type { McpPort, McpToolCatalogPort } from "@tcode/contracts";
import type { RunTCodeProtocolAgentOptions } from "./app/types.js";
import { createTCodeApp } from "./app/create-app.js";
import {
  createNodeReplBrowserBroker,
  type NodeReplBrowserBroker,
} from "./app/node-repl-browser-broker.js";
import {
  openProtocolStartupStorage,
  prepareProtocolStartupStorage,
} from "./tcode-protocol/storage-startup.js";
import { closeSessionStore, getSessionDbPath } from "./app/session-store.js";
import { startHubUsageReporting } from "./app/hub-usage-reporting.js";
import { startProcessProviderRegistryRuntime } from "./app/process-provider-registry-runtime.js";
import { scheduleStartupLogRetentionCleanup } from "./log-retention.js";
import { resolveProcessProviderEndpointRoutingPort } from "./provider-endpoint-routing.js";
import { StartupTimer, startupNow } from "./startup-logging.js";
import { installTCodeProtocolAiSdkWarningLogger } from "./tcode-protocol/ai-sdk-warning-logger.js";
import {
  createOfficialMcpAuthHeadersPort,
  type OfficialMcpAuthRequestContext,
} from "./tcode-protocol/official-mcp-auth-port.js";
import {
  createOfficialMcpTrustedOriginRegistry,
  OFFICIAL_MCP_DEV_TRUSTED_ORIGINS_ENV,
  resolveRuntimeTCodeEndpointOrigin,
  TCODE_WORKSPACE_IDENTITY_ENV,
} from "@tcode/shared";
import { TCodeProtocolAgentServer } from "./tcode-protocol/server.js";
import { TCodeProtocolNdjsonConnection } from "./tcode-protocol/transport.js";
import { reportProtocolRuntimeCleanup } from "./tcode-protocol/runtime-cleanup-reporting.js";
import { startProtocolResourceSampler } from "./tcode-protocol/resource-sampler.js";
import { acquireProtocolStartupResource } from "./tcode-protocol/startup-resource.js";
import { prepareTCodeTelemetryEnv, shutdownTCodeTelemetry } from "./telemetry-bootstrap.js";
import type { TCodeProcessResourceSampler } from "./process-resource-sampler.js";
import {
  applyProtocolPresentationSurface,
  applyProtocolProviderRegistry,
  buildProtocolTCodeAppOptions,
  createProtocolCredentialCipher,
  createProtocolSessionDataFiles,
  startProtocolPluginPrewarm,
} from "./tcode-protocol-entrypoint-helpers.js";

export { applyProtocolPresentationSurface, applyProtocolProviderRegistry };

export async function runTCodeProtocolAgent(
  options: RunTCodeProtocolAgentOptions = {},
): Promise<void> {
  if (options.prepareStorageOnly) {
    const config = createConfig({ env: options.env });
    await prepareProtocolStartupStorage({
      dbPath: getSessionDbPath(config, options.cwd),
      input: options.input ?? process.stdin,
      output: options.output ?? process.stdout,
    });
    return;
  }
  const startupStartedAt = startupNow();
  const presentationSurface = options.presentationSurface ?? "terminal";
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const loggerFactory = createNodeLoggerFactory({ env: options.env });
  const traceContext = createRootTraceContext({
    attributes: {
      entrypoint: "tcode_protocol",
    },
  });
  const logger = loggerFactory.createLogger("tcode").child({
    ...traceContextToLogContext(traceContext),
    module: "bootstrap.tcode_protocol",
  });
  installTCodeProtocolAiSdkWarningLogger(logger);
  const startupTimer = new StartupTimer(
    logger,
    {
      ...traceContextToLogContext(traceContext),
      module: "bootstrap.tcode_protocol",
      startupKind: "tcode_protocol_agent",
    },
    startupStartedAt,
  );
  startupTimer.start("TCode Protocol agent startup started", {
    context: { version: options.version },
    event: "tcode_protocol.startup.started",
    stage: "start",
  });

  // 先停用启动预算：seed 等锁仍由 15 秒共享锁预算兜住，超时按单插件降级回退旧缓存。
  const pluginPreparation = createOfficialPluginPreparation();
  let pluginDiscovery: ReturnType<typeof startProtocolPluginPrewarm>["pluginDiscovery"] | undefined;
  let pluginPrewarm: Promise<void> | undefined;
  let sessionStore: SqliteSessionStore | undefined;
  let serverForCleanup: TCodeProtocolAgentServer | undefined;
  let nodeReplBrowserBroker: NodeReplBrowserBroker | undefined;
  let mcpConnectionPool: McpConnectionPool | undefined;
  let credentialCipherBridge: ReturnType<typeof createProtocolCredentialCipher> | undefined;
  let mcpPort: McpPort | undefined;
  let mcpToolCatalogPort: McpToolCatalogPort | undefined;
  let mcpConfigSourceRegistry: McpConfigSourceRegistry | undefined;
  let skillCatalogSourceRegistry: SkillCatalogSourceRegistry | undefined;
  let mcpTelemetryTracker: McpTelemetryTracker | undefined;
  let mcpResourceSink: ((samples: TCodeMcpResourceSample[]) => void) | undefined;
  let mcpTelemetrySink: ((event: TCodeMcpTelemetryEvent) => void) | undefined;
  let processResourceSampler: TCodeProcessResourceSampler | undefined;
  let providerRegistryRuntime:
    | Awaited<ReturnType<typeof startProcessProviderRegistryRuntime>>
    | undefined;
  let hasPrimaryFailure = false;
  try {
    // 数据库准备先于账号、Registry 和遥测，不把远端材料等待混进迁移门禁。
    const configResult = createConfig({ env: options.env });
    sessionStore = await acquireProtocolStartupResource({
      signal: options.lifecycle?.signal,
      logger,
      disposeLate: (store) => closeSessionStore(store),
      create: () =>
        openProtocolStartupStorage({
          dbPath: getSessionDbPath(configResult),
          output,
          onProgress: (progress) =>
            logger.info("SQLite startup state", {
              event: "tcode_protocol.startup.storage_state",
              ...progress,
            }),
        }),
    });
    const storageRoot = resolvePath(configResult.config.storage.dir);
    const cliStorageRoot = getCliStorageRoot(storageRoot);
    const prewarm = startProtocolPluginPrewarm({
      storageRoot: getPluginStorageRoot(cliStorageRoot),
      env: options.env,
      logger,
      cwd: options.cwd,
      pluginPreparation,
    });
    pluginDiscovery = prewarm.pluginDiscovery;
    pluginPrewarm = prewarm.pluginPrewarm;
    const runtimeEnv = options.env ?? process.env;
    startHubUsageReporting(sessionStore, runtimeEnv);
    options.lifecycle?.signal.throwIfAborted();
    providerRegistryRuntime = await acquireProtocolStartupResource({
      signal: options.lifecycle?.signal,
      logger,
      create: () => startProcessProviderRegistryRuntime(runtimeEnv),
      disposeLate: (runtime) => runtime.dispose(),
    });
    options.lifecycle?.signal.throwIfAborted();
    logger.info("Worker Provider Registry 已就绪", {
      accountRevision: providerRegistryRuntime.snapshot.sourceRevisions.account,
      configRevision: providerRegistryRuntime.snapshot.sourceRevisions.config,
      event: "tcode_protocol.provider_registry.ready",
      module: "bootstrap.tcode_protocol",
      providerCount: providerRegistryRuntime.snapshot.registry.providers.length,
    });
    const runtimeSurface = resolveProtocolRuntimeSurface(runtimeEnv);
    const telemetryEnv = await acquireProtocolStartupResource({
      signal: options.lifecycle?.signal,
      logger,
      disposeLate: () => shutdownTCodeTelemetry(),
      create: () =>
        prepareTCodeTelemetryEnv(runtimeEnv, {
          cliVersion: options.version,
          productVersion: options.env?.TCODE_APP_VERSION,
          runtimeSurface,
        }),
    });
    const telemetryDeviceMid = telemetryEnv.TCODE_TELEMETRY_DEVICE_MID;
    mcpTelemetryTracker =
      configResult.config.features.mcp === false
        ? undefined
        : createMcpTelemetryTracker({
            idSalt: telemetryDeviceMid ?? traceContext.traceId,
            onEvent: (event) => mcpTelemetrySink?.(event),
            onResourceSamples: (samples) => mcpResourceSink?.(samples),
          });
    // 官方 MCP 身份头端口（spec §7.1/§7.2）：连接池构造早于 server，故用惰性 holder 回填。
    // server 就绪前该端口返回 official_auth_unavailable；HTTP tools/call 会匿名交给服务端
    // 返回结构化权限错误，stdio 则把 reason 下发给插件。连接与工具发现都不受影响。
    let officialMcpAuthContext: OfficialMcpAuthRequestContext | undefined;
    credentialCipherBridge = createProtocolCredentialCipher(() => officialMcpAuthContext);
    const mcpCredentialStore = createSharedTCodeCredentialStore({
      env: options.env,
      cipher: credentialCipherBridge.cipher,
    });
    if (!options.providerEndpointRoutingPort) {
      resolveProcessProviderEndpointRoutingPort({
        credentialStore: mcpCredentialStore,
        appVersion: options.version,
        env: options.env,
        logger,
        network: configResult.config.network,
        sourceTitle: "electron",
      });
    }
    // stdio 官方 MCP 没有 url 可供校验，targetOrigin 只能由宿主给出。
    // 与下面 trustedOrigins 的 resolveTCodeApiOrigin 必须是同一个表达式，否则两侧判定分叉。
    const resolveTCodeApiOrigin = (): string =>
      resolveRuntimeTCodeEndpointOrigin(options.env ?? process.env);
    const workspaceIdentity = (options.env ?? process.env)[TCODE_WORKSPACE_IDENTITY_ENV]?.trim();
    const officialMcpAuth = {
      authHeadersPort: createOfficialMcpAuthHeadersPort({
        resolveContext: () => officialMcpAuthContext,
        // workspaceKey 必须遵守仓库约定 `workspaceIdentity?.trim() || workspacePath`，
        // 否则同路径不同 identity 的远端 workspace 在审计上下文里无法区分。
        // 注意：agent 进程当前没有 identity 来源，因此实际多为 undefined，key 退化为 path；
        // 详见 official-mcp-auth-port.ts 的"剩余缺口"说明。
        resolveWorkspace: ({ workspaceIdentity, workspacePath, workspaceKey }) => {
          const path = workspacePath ?? options.cwd;
          if (!path) return undefined;
          const identity = workspaceIdentity?.trim();
          return {
            ...(identity ? { workspaceIdentity: identity } : {}),
            workspaceKey: workspaceKey || identity || path,
            workspacePath: path,
          };
        },
      }),
      resolveTCodeApiOrigin,
      ...(workspaceIdentity ? { workspaceIdentity } : {}),
      // 信任判定只看一条：目标 origin 等于当前 TCode API origin（https）。pluginId 不参与。
      // origin 运行时解析（跟随 production/test 与自建环境），不硬编码域名。
      trustedOrigins: createOfficialMcpTrustedOriginRegistry({
        devTrustedOriginsRaw: (options.env ?? process.env)[OFFICIAL_MCP_DEV_TRUSTED_ORIGINS_ENV],
        resolveTCodeApiOrigin,
      }),
    };
    // MCP elicitation 归属到协议 server 的会话；pool 先于 server 创建，端口延迟绑定。
    let elicitationServer: {
      requestMcpElicitation: McpElicitationPort["requestElicitation"];
      handleMcpNotification: McpNotificationPort["onNotification"];
    } | null = null;
    mcpConnectionPool =
      configResult.config.features.mcp === false
        ? undefined
        : createMcpAdapterConnectionPool({
            mcpOAuth: { credentialStore: mcpCredentialStore },
            elicitation: {
              requestElicitation: (request, elicitationOptions) =>
                elicitationServer
                  ? elicitationServer.requestMcpElicitation(request, elicitationOptions)
                  : Promise.resolve({ action: "decline" as const }),
            },
            // server 通知同样延迟绑定到协议 server。
            notifications: {
              onNotification: (notification) =>
                elicitationServer?.handleMcpNotification(notification),
            },
            clientVersion: options.version ?? "0.0.0",
            nodeFallback: resolveMcpNodeFallbackProvider({
              cliStorageRoot,
              logger,
            }),
            env: options.env,
            logger,
            network: {
              httpProxy: configResult.config.network.httpProxy,
              noProxy: configResult.config.network.noProxy,
              caCertFile: configResult.config.network.caCertFile,
            },
            officialMcpAuth,
            telemetry: mcpTelemetryTracker,
            workingDirectory: options.cwd,
          });
    mcpPort = mcpConnectionPool?.acquireLease({ leaseId: "protocol-settings" });
    mcpToolCatalogPort = mcpConnectionPool
      ? createInMemoryMcpToolCatalog({ platform: process.platform })
      : undefined;
    // 同一 CLI 进程内的会话共用 MCP 配置和 skill 目录 watcher 与读盘结果。
    mcpConfigSourceRegistry = createMcpConfigSourceRegistry({ logger });
    skillCatalogSourceRegistry = createSkillCatalogSourceRegistry({ logger });
    const activeProviderRegistryRuntime = providerRegistryRuntime;
    const modelSelectionFacade = createNodeModelSelectionFacade(
      activeProviderRegistryRuntime.runtime.registryService,
    );
    options.lifecycle?.signal.throwIfAborted();
    const server = (serverForCleanup = new TCodeProtocolAgentServer({
      createTCodeApp: (appOptions = {}) =>
        createTCodeApp(
          buildProtocolTCodeAppOptions({
            appOptions,
            presentationSurface,
            registryService: activeProviderRegistryRuntime.runtime.registryService,
            configuredDefaultModelSelection:
              activeProviderRegistryRuntime.configuredDefaultModelSelection,
            modelSelectionFacade,
            telemetryEnv,
            telemetryDeviceMid,
            nodeReplBrowserBroker,
            mcpConnectionPool,
            mcpToolCatalogPort,
            mcpConfigSourceRegistry,
            skillCatalogSourceRegistry,
            mcpStartupPolicy: "background",
            sendNotification: (notification) => connection.send(notification),
          }),
        ),
      cwd: options.cwd,
      pluginPreparation,
      pluginDiscovery,
      env: options.env,
      loggerFactory,
      mcpPort,
      mcpTelemetry: mcpTelemetryTracker,
      setMcpRuntimeMaintenance: (paused) =>
        mcpConnectionPool?.setServerMaintenance("node_repl", paused) ?? Promise.resolve(0),
      sessionStore,
      sessionDataFiles: createProtocolSessionDataFiles(storageRoot, runtimeEnv),
      syncAccountProviderConfig: activeProviderRegistryRuntime.syncAccountProviderConfig,
      refreshProviderRegistry: async (reason) => {
        await activeProviderRegistryRuntime.runtime.registryService.refresh(reason);
      },
      version: options.version,
    }));
    officialMcpAuthContext = server.officialMcpAuthRequestContext;
    elicitationServer = server;
    if (configResult.config.features.mcp !== false) {
      nodeReplBrowserBroker = createNodeReplBrowserBroker({
        browserControlPort: server.browserControlPort,
        logger,
        platform: process.platform,
      });
      const broker = nodeReplBrowserBroker;
      await acquireProtocolStartupResource({
        signal: options.lifecycle?.signal,
        logger,
        create: () => broker.ready,
      });
    }
    const connection = new TCodeProtocolNdjsonConnection({
      signal: options.lifecycle?.signal,
      clearPostResponseMessages: () => server.clearPostResponseMessages(),
      handleMessage: (message) => server.handleMessage(message),
      input,
      logger,
      onTransportClosed: (error) => server.disconnectClient(error),
      output,
      takePostResponseBatch: (requestId) => server.takePostResponseBatch(requestId),
    });
    server.setNotificationSink((notification) => connection.send(notification));
    mcpResourceSink = (samples) =>
      connection.send({
        method: tcodeProtocolNotifications.mcpResourceSamples,
        params: samples,
      });
    mcpTelemetrySink = (event) => {
      // 五分钟资源通知取代旧内存通知；tracker 内部孤儿事实仍保留原判据。
      if (event.kind === "memory") return;
      connection.send({
        method: tcodeProtocolNotifications.mcpTelemetry,
        params: event,
      });
    };
    connection.start();
    mcpTelemetryTracker?.start();
    processResourceSampler = startProtocolResourceSampler(
      server,
      (message) => connection.send(message),
      logger,
    );
    startupTimer.complete("TCode Protocol agent startup completed", {
      event: "tcode_protocol.startup.completed",
      stage: "total",
    });
    scheduleStartupLogRetentionCleanup(loggerFactory, logger);
    await connection.waitForClose();
  } catch (error) {
    hasPrimaryFailure = true;
    options.lifecycle?.requestShutdown(
      error instanceof Error ? error : new Error("Protocol runtime failed", { cause: error }),
    );
    startupTimer.fail("TCode Protocol agent startup failed", error, {
      event: "tcode_protocol.startup.failed",
      stage: "total",
    });
    throw error;
  } finally {
    credentialCipherBridge?.dispose();
    options.lifecycle?.requestShutdown();
    await reportProtocolRuntimeCleanup({
      hasPrimaryFailure,
      traceContext,

      logger,
      deadlineAt: options.lifecycle?.deadlineAt,
      server: serverForCleanup,
      pluginPreparation: {
        dispose: async () => {
          pluginDiscovery?.dispose();
          await pluginPreparation.dispose();
          await pluginPrewarm;
        },
      },
      processResourceSampler,
      mcpTelemetryTracker,
      nodeReplBrowserBroker,
      mcpPort,
      mcpConnectionPool,
      sessionStore,
      providerRegistryRuntime,
    });
    // 会话关闭有时限；清理后强制关闭 watcher，避免句柄阻止进程退出。
    mcpConfigSourceRegistry?.close();
    skillCatalogSourceRegistry?.close();
  }
}
