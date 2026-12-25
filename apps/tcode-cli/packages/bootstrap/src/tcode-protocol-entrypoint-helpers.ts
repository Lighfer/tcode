import { createCredentialCipherBridge } from "@tcode/shared/credential-security";
import { createNodePluginAdapter } from "@tcode/adapters/plugins";
import { createNodeSessionDataFiles } from "@tcode/adapters/storage";
import {
  TCODE_WORKSPACE_IDENTITY_ENV,
  credentialCipherReplySchema,
  tcodeProtocolMethods,
  tcodeProtocolNotifications,
  type TCodeProtocolNotification,
} from "@tcode/shared";
import type { Logger, McpToolCatalogPort, ModelSelection } from "@tcode/contracts";
import type { McpStartupPolicy, PresentationSurface } from "@tcode/core";
import type { McpConfigSourceRegistry, McpConnectionPool } from "@tcode/adapters/mcp";
import type { SkillCatalogSourceRegistry } from "@tcode/adapters/skills/catalog";
import type { EffectiveModelSelectionResolver } from "@tcode/shared/model-selection";
import { completeNewModelSelection } from "@tcode/provider";
import type { createNodeModelSelectionFacade } from "@tcode/provider-node";

type ModelSelectionFacade = ReturnType<typeof createNodeModelSelectionFacade>;
type ModelCatalogRegistryService = TCodeAppOptions["providerRegistry"];
import type { OfficialPluginPreparation } from "./app/bundled-plugins.js";
import { getCliStorageRoot, getProjectMemoryCliRoot, getProjectMemoryRoot } from "./app/paths.js";
import { resolveTCodePlugins } from "./plugins.js";
import type { TCodeAppOptions } from "./app/types.js";
import type { NodeReplBrowserBroker } from "./app/node-repl-browser-broker.js";
import type { OfficialMcpAuthRequestContext } from "./tcode-protocol/official-mcp-auth-port.js";

export function applyProtocolPresentationSurface(
  options: Omit<TCodeAppOptions, "providerRegistry">,
  presentationSurface: PresentationSurface,
): Omit<TCodeAppOptions, "providerRegistry"> {
  return {
    ...options,
    runtimeConfig: {
      ...options.runtimeConfig,
      presentationSurface,
    },
  };
}

/**
 * 进程级 Registry 已就绪后，它就是当前 Environment 的模型事实源。
 *
 * 旧 workspace snapshot 不再参与 Provider 和 Model 执行。
 */
export function applyProtocolProviderRegistry(
  options: Omit<TCodeAppOptions, "providerRegistry">,
  providerRegistry: TCodeAppOptions["providerRegistry"],
  configuredDefaultModelSelection?: ModelSelection,
): TCodeAppOptions {
  return {
    ...options,
    providerRegistry,
    ...(configuredDefaultModelSelection ? { configuredDefaultModelSelection } : {}),
  };
}

/**
 * 给 Agent 的模型解析能力，只读同进程已应用的 Registry 快照。
 * 需要补齐缺档位时复用界面相同的 completeNewModelSelection 规则并重新解析。
 */
export function createProtocolEffectiveModelSelectionResolver(
  modelSelectionFacade: ModelSelectionFacade,
): EffectiveModelSelectionResolver {
  const resolve = (selection: ModelSelection) =>
    modelSelectionFacade.getView(undefined, undefined, { selection });
  return (selection, options) => {
    let view = resolve(selection);
    if (
      options?.completeMissingReasoningLevel &&
      view.selectionIssue === "reasoning-level-missing" &&
      view.effectiveSelection
    ) {
      const completed = completeNewModelSelection(view, view.effectiveSelection);
      if (completed) view = resolve(completed);
    }
    return {
      effectiveSelection: view.effectiveSelection ?? null,
      selectionIssue: view.selectionIssue,
    };
  };
}

/** 内置 CLI 的凭据加解密只委托已连接 Host，禁止失败后改为本机系统库读取。 */
export function createProtocolCredentialCipher(
  resolveContext: () => OfficialMcpAuthRequestContext | undefined,
) {
  const bridge = createCredentialCipherBridge((request) => {
    const context = resolveContext();
    if (!context) throw new Error("Credential cipher host is unavailable");
    void context
      .requestClient(
        tcodeProtocolMethods.interactionRequestCredentialCipher,
        request,
        credentialCipherReplySchema,
        {},
      )
      .then(
        (reply) => bridge.receive(reply),
        () =>
          bridge.receive({
            requestId: request.requestId,
            result: {
              ok: false,
              error: {
                code: "CREDENTIAL_SECURE_STORAGE_UNAVAILABLE",
                message: "Credential cipher host is unavailable",
              },
            },
          }),
      );
  });
  return bridge;
}

export function buildProtocolTCodeAppOptions(input: {
  appOptions: Partial<TCodeAppOptions>;
  presentationSurface: PresentationSurface;
  registryService: ModelCatalogRegistryService;
  configuredDefaultModelSelection?: ModelSelection;
  modelSelectionFacade: ModelSelectionFacade;
  telemetryEnv: NodeJS.ProcessEnv;
  telemetryDeviceMid?: string;
  nodeReplBrowserBroker?: NodeReplBrowserBroker;
  mcpConnectionPool?: McpConnectionPool;
  mcpToolCatalogPort?: McpToolCatalogPort;
  mcpConfigSourceRegistry?: McpConfigSourceRegistry;
  skillCatalogSourceRegistry?: SkillCatalogSourceRegistry;
  mcpStartupPolicy?: McpStartupPolicy;
  sendNotification: (notification: TCodeProtocolNotification) => void;
}): TCodeAppOptions {
  const {
    appOptions,
    presentationSurface,
    registryService,
    configuredDefaultModelSelection,
    modelSelectionFacade,
    telemetryEnv,
    telemetryDeviceMid,
    nodeReplBrowserBroker,
    mcpConnectionPool,
    mcpToolCatalogPort,
    mcpConfigSourceRegistry,
    skillCatalogSourceRegistry,
    mcpStartupPolicy,
    sendNotification,
  } = input;
  return {
    ...applyProtocolProviderRegistry(
      applyProtocolPresentationSurface(appOptions, presentationSurface),
      registryService,
      configuredDefaultModelSelection,
    ),
    // 只读同进程已应用快照；不为子任务另发 Host RPC，也不在 ModelFactory 偷换模型。
    resolveEffectiveModelSelection:
      createProtocolEffectiveModelSelectionResolver(modelSelectionFacade),
    env: {
      ...telemetryEnv,
      ...appOptions.env,
      ...(telemetryDeviceMid ? { TCODE_TELEMETRY_DEVICE_MID: telemetryDeviceMid } : {}),
    },
    ...(nodeReplBrowserBroker ? { nodeReplBrowserBroker } : {}),
    ...(mcpConnectionPool
      ? {
          mcpPortFactory: (portInput) =>
            mcpConnectionPool.acquireLease({
              leaseId: appOptions.sessionId,
              sessionId: appOptions.sessionId,
              resolveServerConfig: portInput.resolveServerConfig,
            }),
        }
      : {}),
    ...(mcpToolCatalogPort ? { mcpToolCatalogPort } : {}),
    ...(mcpConfigSourceRegistry ? { mcpConfigSourceRegistry } : {}),
    ...(skillCatalogSourceRegistry ? { skillCatalogSourceRegistry } : {}),
    ...(mcpStartupPolicy ? { mcpStartupPolicy } : {}),
    onToolExecResource: (params) =>
      sendNotification({ method: tcodeProtocolNotifications.toolExecResource, params }),
  };
}

export function startProtocolPluginPrewarm(input: {
  storageRoot: string;
  env?: NodeJS.ProcessEnv;
  logger: Logger;
  cwd?: string;
  pluginPreparation: OfficialPluginPreparation;
}) {
  const pluginDiscovery = createNodePluginAdapter({ storageRoot: input.storageRoot });
  const env = input.env ?? process.env;
  const pluginPrewarm = resolveTCodePlugins({
    pluginDiscovery,
    workspaceIdentity: env[TCODE_WORKSPACE_IDENTITY_ENV]?.trim(),
    env: input.env,
    logger: input.logger,
    workingDirectory: input.cwd,
    pluginPreparation: input.pluginPreparation,
  }).then(
    () => undefined,
    (error: unknown) => {
      if (!input.pluginPreparation.signal.aborted)
        input.logger.warn("Plugin startup preparation failed", {
          event: "tcode_protocol.plugins.prewarm.failed",
          errorType: error instanceof Error ? error.name : typeof error,
        });
    },
  );
  return { pluginDiscovery, pluginPrewarm };
}

/** 会话附件沿用 CLI 存储配置，记忆的统计与清理必须和运行时命中同一目录。 */
export function createProtocolSessionDataFiles(
  storageRoot: string,
  env?: Record<string, string | undefined>,
) {
  const cliStorageRoot = getCliStorageRoot(storageRoot);
  const memoryCliRoot = getProjectMemoryCliRoot(cliStorageRoot, env);
  return createNodeSessionDataFiles({
    cliStorageRoot,
    memoryRoot: ({ workspacePath, workspaceIdentity }) =>
      getProjectMemoryRoot(memoryCliRoot, workspacePath, workspaceIdentity),
  });
}
