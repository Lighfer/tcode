import { IGenUiService } from "@tcode/services";
import { ProxyChannel, type IChannelClient } from "@tcode/rpc";
import {
  IProjectService,
  IManagedWorktreeService,
  IFileService,
  IMediaPreviewService,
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
  IManagedWorktreeInventoryService,
  ICuaPermissionService,
  IConversationShareService,
  IFileWatcherService,
  IModelSelectionService,
  IProviderSettingsService,
  IProviderProvisioningTargetService,
  IUsageStatsService,
  IClientConfigService,
  IHubMessagesService,
  IClientScenesService,
  ISkillsService,
  ISkillSyncService,
  IMcpSyncService,
  IUserConfigSyncService,
  IDeviceSyncStateService,
  IExtensionsService,
  IExtensionViewsService,
  IExtensionGrantsService,
  IPluginUiAppToolsService,
  IPluginUiSamplingService,
  IPluginUiBridgeService,
  IPluginSyncService,
  IPluginsService,
  IPluginManagementService,
  ISubagentsService,
  ICommandsService,
  IHooksService,
  IMemoryService,
  IOutputStyleService,
  ISettingsSyncService,
  IConfigBackupService,
  IPromptAttachmentTransferService,
  IWindowControllerService,
  type IServiceAccessor,
} from "@tcode/services";

/** 由当前连接端口的所有者声明。未传的可选服务不向旧 Host 请求频道。 */
export interface RemoteServiceAccessOptions {
  extensionsService?: boolean;
  managedWorktreeService?: boolean;
  managedWorktreeInventoryService?: boolean;
  userConfigSyncService?: boolean;
  deviceSyncStateService?: boolean;
}

/** 为一个 ChannelClient 创建类型安全的服务代理。底层连接由调用方随端口一起释放。 */
export class RemoteServiceAccess implements IServiceAccessor {
  readonly projectService: IProjectService;
  readonly managedWorktreeService?: IManagedWorktreeService;
  readonly managedWorktreeInventoryService?: IManagedWorktreeInventoryService;
  readonly fileService: IFileService;
  readonly mediaPreviewService: IMediaPreviewService;
  readonly gitService: IGitService;
  readonly gitCheckpointService: IGitCheckpointService;
  readonly systemService: ISystemService;
  readonly terminalService: ITerminalService;
  readonly settingService: ISettingService;
  readonly onboardingRecordService: IOnboardingRecordService;
  readonly credentialService: ICredentialService;
  readonly broadcastService: IBroadcastService;
  readonly tcodeTaskService: ITCodeTaskService;
  readonly windowControllerService: IWindowControllerService;
  readonly tcodeAgentService: ITCodeAgentService;
  readonly tcodeSessionService: ITCodeSessionService;
  // cuaPermissionService 在 IServiceAccessor 上是可选（远端 host 不提供），但桌面 renderer
  // 经 RPC 一定能拿到（main host 始终注册此 descriptor；非 macOS / 未启用时方法返回 available:false）。
  readonly cuaPermissionService: ICuaPermissionService;
  readonly conversationShareService: IConversationShareService;
  readonly fileWatcherService: IFileWatcherService;
  readonly providerSettingsService: IProviderSettingsService;
  readonly modelSelectionService: IModelSelectionService;
  /** Host-only target proxy；不属于 IServiceAccessor，避免向 Renderer 暴露 Secret 写入接口。 */
  readonly providerProvisioningTargetService!: IProviderProvisioningTargetService;
  readonly usageStatsService: IUsageStatsService;
  readonly clientConfigService: IClientConfigService;
  readonly hubMessagesService: IHubMessagesService;
  readonly clientScenesService: IClientScenesService;
  readonly skillsService: ISkillsService;
  readonly skillSyncService: ISkillSyncService;
  readonly mcpSyncService: IMcpSyncService;
  readonly userConfigSyncService?: IUserConfigSyncService;
  readonly deviceSyncStateService?: IDeviceSyncStateService;
  /** 仅 desktop base attachment 注册：扩展（docs/plugins/extension-host.md）。 */
  readonly extensionsService?: IExtensionsService;
  readonly extensionViewsService?: IExtensionViewsService;
  readonly extensionGrantsService?: IExtensionGrantsService;
  readonly genUiService: IGenUiService;
  readonly pluginUiBridgeService: IPluginUiBridgeService;
  readonly pluginUiSamplingService: IPluginUiSamplingService;
  readonly pluginUiAppToolsService: IPluginUiAppToolsService;
  readonly pluginSyncService: IPluginSyncService;
  readonly pluginsService: IPluginsService;
  readonly pluginManagementService: IPluginManagementService;
  readonly subagentsService: ISubagentsService;
  readonly commandsService: ICommandsService;
  readonly hooksService: IHooksService;
  readonly memoryService: IMemoryService;
  readonly outputStyleService: IOutputStyleService;
  readonly settingsSyncService: ISettingsSyncService;
  readonly configBackupService: IConfigBackupService;
  readonly promptAttachmentTransferService: IPromptAttachmentTransferService;

  constructor(channelClient: IChannelClient, options: RemoteServiceAccessOptions = {}) {
    this.projectService = ProxyChannel.toService<IProjectService>(
      channelClient.getChannel(IProjectService.channelName),
    );
    // 代理对象不能证明远端注册了频道；只在桌面 base 明确提供能力时创建，避免远程/手机误订阅。
    this.managedWorktreeService = options.managedWorktreeService
      ? ProxyChannel.toService<IManagedWorktreeService>(
          channelClient.getChannel(IManagedWorktreeService.channelName),
        )
      : undefined;
    // 设备级管理（设置页 Worktrees）：本机 base 与声明了能力的远端 source-settings 才创建。
    this.managedWorktreeInventoryService = options.managedWorktreeInventoryService
      ? ProxyChannel.toService<IManagedWorktreeInventoryService>(
          channelClient.getChannel(IManagedWorktreeInventoryService.channelName),
        )
      : undefined;
    this.fileService = ProxyChannel.toService<IFileService>(
      channelClient.getChannel(IFileService.channelName),
    );
    // Host 已注册 media-preview channel，但遗漏 renderer proxy 时，PreviewPane
    // 会静默回退到 8 MiB 的 file.readMediaPreview，导致大 MP4 无法打开。
    this.mediaPreviewService = ProxyChannel.toService<IMediaPreviewService>(
      channelClient.getChannel(IMediaPreviewService.channelName),
    );
    this.gitService = ProxyChannel.toService<IGitService>(
      channelClient.getChannel(IGitService.channelName),
    );
    this.gitCheckpointService = ProxyChannel.toService<IGitCheckpointService>(
      channelClient.getChannel(IGitCheckpointService.channelName),
    );
    this.systemService = ProxyChannel.toService<ISystemService>(
      channelClient.getChannel(ISystemService.channelName),
    );
    this.terminalService = ProxyChannel.toService<ITerminalService>(
      channelClient.getChannel(ITerminalService.channelName),
    );
    this.settingService = ProxyChannel.toService<ISettingService>(
      channelClient.getChannel(ISettingService.channelName),
    );
    this.onboardingRecordService = ProxyChannel.toService<IOnboardingRecordService>(
      channelClient.getChannel(IOnboardingRecordService.channelName),
    );
    this.credentialService = ProxyChannel.toService<ICredentialService>(
      channelClient.getChannel(ICredentialService.channelName),
    );
    this.broadcastService = ProxyChannel.toService<IBroadcastService>(
      channelClient.getChannel(IBroadcastService.channelName),
    );
    this.tcodeTaskService = ProxyChannel.toService<ITCodeTaskService>(
      channelClient.getChannel(ITCodeTaskService.channelName),
    );
    this.windowControllerService = ProxyChannel.toService<IWindowControllerService>(
      channelClient.getChannel(IWindowControllerService.channelName),
    );
    this.tcodeAgentService = ProxyChannel.toService<ITCodeAgentService>(
      channelClient.getChannel(ITCodeAgentService.channelName),
    );
    this.tcodeSessionService = ProxyChannel.toService<ITCodeSessionService>(
      channelClient.getChannel(ITCodeSessionService.channelName),
    );
    this.cuaPermissionService = ProxyChannel.toService<ICuaPermissionService>(
      channelClient.getChannel(ICuaPermissionService.channelName),
    );
    this.conversationShareService = ProxyChannel.toService<IConversationShareService>(
      channelClient.getChannel(IConversationShareService.channelName),
    );
    this.fileWatcherService = ProxyChannel.toService<IFileWatcherService>(
      channelClient.getChannel(IFileWatcherService.channelName),
    );
    this.providerSettingsService = ProxyChannel.toService<IProviderSettingsService>(
      channelClient.getChannel(IProviderSettingsService.channelName),
    );
    this.modelSelectionService = ProxyChannel.toService<IModelSelectionService>(
      channelClient.getChannel(IModelSelectionService.channelName),
    );
    Object.defineProperty(this, "providerProvisioningTargetService", {
      value: ProxyChannel.toService<IProviderProvisioningTargetService>(
        channelClient.getChannel(IProviderProvisioningTargetService.channelName),
      ),
      enumerable: false,
    });
    this.usageStatsService = ProxyChannel.toService<IUsageStatsService>(
      channelClient.getChannel(IUsageStatsService.channelName),
    );
    this.clientConfigService = ProxyChannel.toService<IClientConfigService>(
      channelClient.getChannel(IClientConfigService.channelName),
    );
    this.hubMessagesService = ProxyChannel.toService<IHubMessagesService>(
      channelClient.getChannel(IHubMessagesService.channelName),
    );
    this.clientScenesService = ProxyChannel.toService<IClientScenesService>(
      channelClient.getChannel(IClientScenesService.channelName),
    );
    this.skillsService = ProxyChannel.toService<ISkillsService>(
      channelClient.getChannel(ISkillsService.channelName),
    );
    this.skillSyncService = ProxyChannel.toService<ISkillSyncService>(
      channelClient.getChannel(ISkillSyncService.channelName),
    );
    this.mcpSyncService = ProxyChannel.toService<IMcpSyncService>(
      channelClient.getChannel(IMcpSyncService.channelName),
    );
    // 本机和远端都能提供用户配置，同步结果记录只通过桌面本机端口访问。
    if (options.userConfigSyncService) {
      this.userConfigSyncService = ProxyChannel.toService<IUserConfigSyncService>(
        channelClient.getChannel(IUserConfigSyncService.channelName),
      );
    }
    if (options.deviceSyncStateService) {
      this.deviceSyncStateService = ProxyChannel.toService<IDeviceSyncStateService>(
        channelClient.getChannel(IDeviceSyncStateService.channelName),
      );
    }
    this.extensionsService = options.extensionsService
      ? ProxyChannel.toService<IExtensionsService>(
          channelClient.getChannel(IExtensionsService.channelName),
        )
      : undefined;
    // 扩展视图门面与扩展门面同一开关：同一个 Window Host 服务，只是另一个频道（§8）。
    this.extensionViewsService = options.extensionsService
      ? ProxyChannel.toService<IExtensionViewsService>(
          channelClient.getChannel(IExtensionViewsService.channelName),
        )
      : undefined;
    // 扩展授权门面与扩展门面同一开关（§17.7）：只在桌面 base 连接打开，不进手机白名单。
    this.extensionGrantsService = options.extensionsService
      ? ProxyChannel.toService<IExtensionGrantsService>(
          channelClient.getChannel(IExtensionGrantsService.channelName),
        )
      : undefined;
    this.genUiService = ProxyChannel.toService<IGenUiService>(
      channelClient.getChannel(IGenUiService.channelName),
    );
    this.pluginUiBridgeService = ProxyChannel.toService<IPluginUiBridgeService>(
      channelClient.getChannel(IPluginUiBridgeService.channelName),
    );
    this.pluginUiSamplingService = ProxyChannel.toService<IPluginUiSamplingService>(
      channelClient.getChannel(IPluginUiSamplingService.channelName),
    );
    this.pluginUiAppToolsService = ProxyChannel.toService<IPluginUiAppToolsService>(
      channelClient.getChannel(IPluginUiAppToolsService.channelName),
    );
    this.pluginSyncService = ProxyChannel.toService<IPluginSyncService>(
      channelClient.getChannel(IPluginSyncService.channelName),
    );
    this.pluginsService = ProxyChannel.toService<IPluginsService>(
      channelClient.getChannel(IPluginsService.channelName),
    );
    this.pluginManagementService = ProxyChannel.toService<IPluginManagementService>(
      channelClient.getChannel(IPluginManagementService.channelName),
    );
    this.subagentsService = ProxyChannel.toService<ISubagentsService>(
      channelClient.getChannel(ISubagentsService.channelName),
    );
    this.commandsService = ProxyChannel.toService<ICommandsService>(
      channelClient.getChannel(ICommandsService.channelName),
    );
    this.hooksService = ProxyChannel.toService<IHooksService>(
      channelClient.getChannel(IHooksService.channelName),
    );
    this.memoryService = ProxyChannel.toService<IMemoryService>(
      channelClient.getChannel(IMemoryService.channelName),
    );
    this.outputStyleService = ProxyChannel.toService<IOutputStyleService>(
      channelClient.getChannel(IOutputStyleService.channelName),
    );
    this.settingsSyncService = ProxyChannel.toService<ISettingsSyncService>(
      channelClient.getChannel(ISettingsSyncService.channelName),
    );
    this.configBackupService = ProxyChannel.toService<IConfigBackupService>(
      channelClient.getChannel(IConfigBackupService.channelName),
    );
    this.promptAttachmentTransferService = ProxyChannel.toService<IPromptAttachmentTransferService>(
      channelClient.getChannel(IPromptAttachmentTransferService.channelName),
    );
  }
}
