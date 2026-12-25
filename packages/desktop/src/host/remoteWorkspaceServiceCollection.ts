/* eslint-disable max-lines -- 远程 workspace 服务注册需集中维护，以保持依赖注入顺序 */
import {
  ServiceCollection,
  IFileService,
  IGitService,
  IGitCheckpointService,
  ISystemService,
  ITerminalService,
  ISettingService,
  IOnboardingRecordService,
  ICredentialService,
  IBroadcastService,
  ITCodeTaskService,
  ITCodeAgentService,
  ITCodeSessionService,
  IConversationShareService,
  IProjectService,
  IManagedWorktreeInventoryService,
  IFileWatcherService,
  IModelSelectionService,
  IProviderSettingsService,
  IUsageStatsService,
  IClientConfigService,
  IClientScenesService,
  ISkillsService,
  ISkillSyncService,
  IMcpSyncService,
  IUserConfigSyncService,
  IPluginSyncService,
  IPluginsService,
  IPluginManagementService,
  ISubagentsService,
  ICommandsService,
  IHooksService,
  IMemoryService,
  IOutputStyleService,
  IGenUiService,
  ISettingsSyncService,
  IConfigBackupService,
  IPromptAttachmentTransferService,
  type IServiceAccessor,
} from "@tcode/services";
import {
  ConversationShareHttpClient,
  ConversationShareService,
  createConversationShareDeviceTokenProvider,
  createSettingService,
  createCredentialService,
  createBroadcastService,
  createNodeApiClient,
  createHostApiNetworkTransport,
  registerHostApiNetworkTransportForDispose,
  createSettingsSyncService,
  createUnsupportedConfigBackupService,
  createUsageStatsService,
  createClientScenesService,
  createServiceLogger,
  createRemoteOutputStyleService,
  createRemoteConversationShareArtifactSource,
} from "@tcode/services/node";
import {
  buildRuntimeTCodeApiUrl,
  DEFAULT_TCODE_MODEL_CONTEXT_BUDGET_STRATEGY,
  type TCodeSessionRuntimePreferencesResult,
} from "@tcode/shared";
import { assertLegacyRemoteWorkspaceRpcContract } from "./legacyRemoteWorkspaceRpcContract.js";
import { resolveRemoteManagedWorktreeInventoryService } from "./managedWorktreeInventoryService.js";
import {
  createRemoteProviderProvisioningExecutorFromWorkspace,
  registerRemoteProviderProvisioningExecutor,
} from "./remoteProviderProvisioningService.js";

const runtimePreferencesLogger = createServiceLogger("remote-runtime-preferences");

export function createRemoteWorkspaceServiceCollection(params: {
  clientConfigService: IClientConfigService;
  connectionServices: IServiceAccessor;
  sourceServices?: ServiceCollection;
  localOnboardingRecordService: IOnboardingRecordService;
  parentPort: Parameters<typeof createBroadcastService>[0];
  createReportingRemoteTCodeTaskService: <T extends object>(service: T) => T;
  createRemotePromptAttachmentTaskService: <T extends object>(service: T) => T;
  createRemotePromptAttachmentSessionService: <T extends object>(service: T) => T;
  promptAttachmentTransferService: IPromptAttachmentTransferService;
  runtimePreferencesBridge: {
    onError: (error: unknown) => void;
  };
}): ServiceCollection {
  assertLegacyRemoteWorkspaceRpcContract(params.connectionServices);
  const localSettingService = createSettingService();
  const localCredentialService = createCredentialService();
  const hostApiNetworkTransport = createHostApiNetworkTransport(async () => {
    const settings = await localSettingService.get();
    return {
      httpProxy: settings.httpProxy,
      noProxy: settings.httpProxyNoProxy,
      caCertPath: settings.httpProxyCaCertPath,
    };
  });
  const localApiClient = createNodeApiClient({
    fetchImpl: hostApiNetworkTransport.fetch,
  });
  const localBroadcastService = createBroadcastService(params.parentPort);
  const conversationShareClient = new ConversationShareHttpClient({
    // 远端 workspace 的分享也必须使用真实 API；本地 Mock 仅用于单测，不生成无法跨进程访问的链接。
    apiClient: localApiClient,
    baseUrl: buildRuntimeTCodeApiUrl(process.env, "/api/v1"),
    tokenProvider: createConversationShareDeviceTokenProvider(localCredentialService),
  });
  const conversationShareService = new ConversationShareService({
    tcodeAgentService: params.connectionServices.tcodeAgentService,
    client: conversationShareClient,
    artifactSource: createRemoteConversationShareArtifactSource(
      params.connectionServices.fileService,
    ),
  });
  const reportingRemoteTCodeTaskService = params.createReportingRemoteTCodeTaskService(
    params.connectionServices.tcodeTaskService,
  );
  // 手机 remote 的 replayable mirror 在 reporting wrapper 中发布用户消息；
  // 附件物化必须包在 reporting 外层，确保 mirror 和真正发给远端 agent 的 prompt 使用同一份远端路径。
  const remoteTCodeTaskService = params.createRemotePromptAttachmentTaskService(
    reportingRemoteTCodeTaskService,
  );
  const remoteTCodeSessionService = params.createRemotePromptAttachmentSessionService(
    params.connectionServices.tcodeSessionService,
  );
  const remoteProviderProvisioningService =
    createRemoteProviderProvisioningExecutorFromWorkspace(params);

  // 网络与工具偏好属于桌面。记忆开关跟随执行设备，避免在远端使用本机的写入偏好。
  const { onError } = params.runtimePreferencesBridge;
  params.connectionServices.tcodeAgentService.onDynamicSessionRuntimePreferencesRequest()(
    (request) => {
      const startedAt = Date.now();
      const requestContext = {
        event: "tcode_protocol.runtime_preferences.host_request_received",
        module: "desktop.host.remote_workspace",
        requestId: request.requestId,
        scope: request.scope,
        sessionId: request.sessionId,
      };
      // 诊断：Agent 侧超时只能说明没有拿到响应；这里记录 Host 是否收到请求，
      // 用“收到但无 response”区分 transport 丢包和设置读取卡住。
      runtimePreferencesLogger.info(
        undefined,
        "runtime preferences host request received",
        requestContext,
      );
      void (async () => {
        const trackStage = <T>(stage: string, promise: Promise<T>): Promise<T> => {
          const stageStartedAt = Date.now();
          return promise.then(
            (value) => {
              runtimePreferencesLogger.debug(
                undefined,
                "runtime preferences host stage completed",
                {
                  ...requestContext,
                  durationMs: Math.max(0, Date.now() - stageStartedAt),
                  stage,
                },
              );
              return value;
            },
            (error: unknown) => {
              runtimePreferencesLogger.warn(undefined, "runtime preferences host stage failed", {
                ...requestContext,
                durationMs: Math.max(0, Date.now() - stageStartedAt),
                error: error instanceof Error ? error.message : String(error),
                stage,
              });
              throw error;
            },
          );
        };
        let resolution:
          | { status: "resolved"; preferences: TCodeSessionRuntimePreferencesResult }
          | { status: "failed"; message: string };
        try {
          // 与本地 Host 同源：固定预算不依赖配置网关，远程/手机偏好响应不再串行等待网络。
          const [settings, deviceSettings] = await Promise.all([
            trackStage("settings", localSettingService.get()),
            trackStage("device-settings", params.connectionServices.settingService.get()),
          ]);
          const modelContextBudgetStrategy = DEFAULT_TCODE_MODEL_CONTEXT_BUDGET_STRATEGY;
          resolution = {
            status: "resolved",
            preferences: {
              askUserQuestionAutoResolutionEnabled:
                settings.askUserQuestionAutoResolutionEnabled !== false,
              nativeSearchEnhancementsEnabled: settings.nativeSearchEnhancementsEnabled !== false,
              toolSearchMode:
                (settings as { toolSearchMode?: "auto" | "local" | "off" }).toolSearchMode ?? "off",
              totalTokensReminderEnabled: settings.totalTokensReminderEnabled === true,
              agentAlwaysBackgroundEnabled: settings.agentAlwaysBackgroundEnabled !== false,
              webFetchEnabled: settings.webFetchEnabled === true,
              webFetchPrivateNetworkEnabled: settings.webFetchPrivateNetworkEnabled === true,
              webSearchEnabled: settings.webSearchEnabled === true,
              memoryEnabled: deviceSettings.memoryEnabled === true,
              modelContextBudgetStrategy,
              // remote workspace 与本地 Host 保持同一 scope 边界，首次执行不得再次等待 client config。
              ...(request.scope === "user-execution" && settings.integratedTerminalShell
                ? { integratedTerminalShell: settings.integratedTerminalShell }
                : {}),
            },
          };
        } catch (error) {
          resolution = {
            status: "failed",
            message: error instanceof Error ? error.message : String(error),
          };
          runtimePreferencesLogger.warn(undefined, "runtime preferences host resolution failed", {
            ...requestContext,
            durationMs: Math.max(0, Date.now() - startedAt),
            error: resolution.message,
          });
        }
        // 只把设置读取失败编码为 -32603；发送失败交给最终 onError 记录，不能重试同一请求。
        await params.connectionServices.tcodeAgentService.respondSessionRuntimePreferences({
          requestId: request.requestId,
          resolution,
        });
        runtimePreferencesLogger.info(undefined, "runtime preferences host response sent", {
          ...requestContext,
          durationMs: Math.max(0, Date.now() - startedAt),
          resolutionStatus: resolution.status,
        });
      })().catch((error: unknown) => {
        runtimePreferencesLogger.warn(undefined, "runtime preferences host response failed", {
          ...requestContext,
          durationMs: Math.max(0, Date.now() - startedAt),
          error: error instanceof Error ? error.message : String(error),
        });
        onError(error);
      });
    },
  );

  // Web 手机远控进入 SSH task 时只连到 remote workspace host，
  // 没有桌面 renderer 那层 `baseServices + remoteServices` 合并。
  // 因此这里为 remote workspace host 补齐本地全局 channel；文件、终端、TCode Agent 仍来自远端，
  // 手机沿用本机设置与凭据。桌面远端端口按连接提供设备设置，模型供应商由目标环境负责。
  const services = new ServiceCollection()
    .register(IFileService, params.connectionServices.fileService)
    .register(IGitService, params.connectionServices.gitService)
    .register(IGitCheckpointService, params.connectionServices.gitCheckpointService)
    .register(ISystemService, params.connectionServices.systemService)
    .register(ITerminalService, params.connectionServices.terminalService)
    .register(ISettingService, localSettingService)
    // 手机重建远程 Root 后曾因缺少此通道误弹引导；复用 Local Host owner，保持记录与登录态同源。
    .register(IOnboardingRecordService, params.localOnboardingRecordService)
    .register(ICredentialService, localCredentialService)
    .register(IBroadcastService, localBroadcastService)
    .register(ITCodeTaskService, remoteTCodeTaskService)
    .register(ITCodeAgentService, params.connectionServices.tcodeAgentService)
    .register(ITCodeSessionService, remoteTCodeSessionService)
    .register(IConversationShareService, conversationShareService)
    // 项目组织属于远端 Host，沿现有 attachment 透传；旧端缺少能力时由 UI 保留只读单目录视图。
    .register(IProjectService, params.connectionServices.projectService)
    // 设置页按设备管理 worktree：使用远端 inventory；旧端缺能力时给出明确不支持，不回落本机。
    .register(
      IManagedWorktreeInventoryService,
      resolveRemoteManagedWorktreeInventoryService(params.connectionServices),
    )
    .register(IFileWatcherService, params.connectionServices.fileWatcherService)
    // Provider/Model 事实属于目标 Environment。远端 workspace 的选择和设置视图
    // 必须直接读取远端 Registry，不能继续显示 Desktop 本地 Provider。
    .register(IModelSelectionService, params.connectionServices.modelSelectionService)
    .register(IProviderSettingsService, params.connectionServices.providerSettingsService)
    .register(
      IUsageStatsService,
      createUsageStatsService({
        tcodeAgentService: params.connectionServices.tcodeAgentService,
      }),
    )
    .register(IClientConfigService, params.clientConfigService)
    .register(IClientScenesService, createClientScenesService({ apiClient: localApiClient }))
    // 远端 workspace 的项目级 skills/plugins/commands 位于 SSH/Docker 文件系统。
    // 这里必须透出远端服务，避免本机服务拿远端 workspacePath 去本机目录扫描。
    .register(ISkillsService, params.connectionServices.skillsService)
    .register(ISkillSyncService, params.connectionServices.skillSyncService)
    .register(IMcpSyncService, params.connectionServices.mcpSyncService)
    .register(IPluginSyncService, params.connectionServices.pluginSyncService)
    .register(IPluginsService, params.connectionServices.pluginsService)
    // 远端设置页插件管理也必须打到远端 agent（插件目录在远端文件系统）。
    .register(IPluginManagementService, params.connectionServices.pluginManagementService)
    .register(ICommandsService, params.connectionServices.commandsService)
    // 项目定义与记忆文件属于目标 Host，不能用远端路径读写桌面文件系统。
    .register(ISubagentsService, params.connectionServices.subagentsService)
    .register(IHooksService, params.connectionServices.hooksService)
    .register(IMemoryService, params.connectionServices.memoryService)
    .register(
      IOutputStyleService,
      createRemoteOutputStyleService(params.connectionServices.outputStyleService),
    )
    // Gen UI 文件由执行 Host 校验读取；widget 状态和沙箱仍由 UI 明确使用 Desktop base 服务。
    .register(IGenUiService, params.connectionServices.genUiService)
    .register(
      ISettingsSyncService,
      createSettingsSyncService({ settingService: localSettingService }),
    )
    .register(IConfigBackupService, createUnsupportedConfigBackupService())
    .register(IPromptAttachmentTransferService, params.promptAttachmentTransferService);
  // 旧目标缺少统一通道时保留能力缺失，不能用本机服务接管远端写入。
  if (params.connectionServices.userConfigSyncService) {
    services.register(IUserConfigSyncService, params.connectionServices.userConfigSyncService);
  }
  registerHostApiNetworkTransportForDispose(services, hostApiNetworkTransport);
  registerRemoteProviderProvisioningExecutor(services, remoteProviderProvisioningService);
  return services;
}
