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
import type { Logger, ModelSelection } from "@tcode/contracts";
import type { PresentationSurface } from "@tcode/core";
import type { McpConnectionPool } from "@tcode/adapters/mcp";
import type { createNodeModelSelectionFacade } from "@tcode/provider-node";

type ModelSelectionFacade = ReturnType<typeof createNodeModelSelectionFacade>;
type ModelCatalogRegistryService = TCodeAppOptions["providerRegistry"];
import type { OfficialPluginPreparation } from "./app/bundled-plugins.js";
import { getCliStorageRoot, getProjectMemoryRoot } from "./app/paths.js";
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
    sendNotification,
  } = input;
  return {
    ...applyProtocolProviderRegistry(
      applyProtocolPresentationSurface(appOptions, presentationSurface),
      registryService,
      configuredDefaultModelSelection,
    ),
    // 只读同进程已应用快照；不为子任务另发 Host RPC，也不在 ModelFactory 偷换模型。
    resolveEffectiveModelSelection: (selection) => {
      const view = modelSelectionFacade.getView(undefined, undefined, { selection });
      return {
        effectiveSelection: view.effectiveSelection ?? null,
        selectionIssue: view.selectionIssue,
      };
    },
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

export function createProtocolSessionDataFiles(storageRoot: string) {
  const cliStorageRoot = getCliStorageRoot(storageRoot);
  return createNodeSessionDataFiles({
    cliStorageRoot,
    memoryRoot: ({ workspacePath, workspaceIdentity }) =>
      getProjectMemoryRoot(cliStorageRoot, workspacePath, workspaceIdentity),
  });
}
