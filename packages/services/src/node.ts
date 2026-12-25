import { projectRemoteTaskIndex } from "./session/remoteTaskIndexProjection.js";
export { createRemoteWorkspaceIdentityAccess } from "./remoteWorkspaceIdentityAccess.js";
import { createProjectService, createProjectDataPort, IProjectService } from "./project/index.js";
import {
  createManagedWorktreeServices,
  createWorktreeRemovalGate,
  IManagedWorktreeInventoryService,
  IManagedWorktreeService,
} from "#src/managed-worktree-tasks/index.js";
export {
  createManagedWorktreeRouter,
  managedWorktreeDeviceKeyForTarget,
  managedWorktreeDeviceKeyForWorkspaceIdentity,
  type ManagedWorktreeRouter,
} from "#src/managed-worktree-tasks/index.js";
import { walkStorageRoot } from "./storage/adapters/fsWalker.js";
import { createAppControlService } from "#src/app-control/index.js";
import {
  createAppControlDiscoveryDirectory,
  type AppControlDiscoveryConnection,
} from "#src/app-control/discovery-directory.js";
import type {
  AppControlNavigationPort,
  AppControlService,
  AppControlServiceHandle,
} from "#src/app-control/contract.js";
export type {
  AppControlNavigationPort,
  AppControlBinding,
  AppControlServiceHandle,
} from "#src/app-control/contract.js";
import { createGitWorktreeRepo } from "#src/git/managed-worktree/index.js";
import { createGitCommandProvider } from "#src/git/providers/gitCommandProvider.js";
import { HOST_WORKTREE_COMMAND } from "#src/tcode-agent/tcodeAgent.js";
import {
  createSystemCredentialCipher,
  createServerCredentialCipher,
  type CredentialCipher,
} from "@tcode/shared/credential-security";
export { createServerCredentialCipher };
export type { CredentialCipher };
import { Emitter } from "@tcode/rpc";
import {
  getWorkspaceCheckpointDirectory,
  withWorkspaceCheckpointLock,
} from "./git/repo/gitCheckpointStore.js";
import { createProjectStorage } from "./project-storage/index.js";
import {
  createDynamicWorkflowClientConfig,
  normalizeDynamicWorkflowMode,
  resolveWorkspaceKey,
  TCODE_CLIENT_LANGUAGE_ENV,
  type DynamicWorkflowMode,
} from "@tcode/shared";
import { deriveSessionCreationId } from "@tcode/shared/node";
export { localRuntimeNetworkCapture } from "./tcode-agent/localRuntimeNetworkCapture.js";
import { IGenUiService } from "./gen-ui/contract.js";
import { createGenUiService } from "./gen-ui/node.js";
import {
  IPluginUiAppToolsService,
  IPluginUiSamplingService,
  createPluginUiSamplingService,
  IPluginUiBridgeService,
  createPluginUiAppToolsService,
  createPluginUiBridgeService,
} from "./plugin-ui-bridge/index.js";
import type { PluginSandboxHandle, PluginSandboxRegisterInput } from "@tcode/shared/mcp-apps";
import { createPluginUiAccountBindings } from "./plugin-ui-bridge/instanceAccounts.js";
/* eslint-disable max-lines -- host process 服务注册和启动装配需要集中维护，拆散后会更难追踪依赖注入顺序 */
// Node.js service implementations — NOT safe to import in browser code
import { randomBytes, randomUUID } from "node:crypto";
import { createOutputStyleService } from "./output-style/outputStyleService.js";
import { IOutputStyleService } from "./output-style/outputStyle.js";
export { createOutputStyleService } from "./output-style/outputStyleService.js";
export { createRemoteOutputStyleService } from "./output-style/remoteOutputStyleService.js";
import type { ComputerUsePluginRuntimeDescriptor } from "@tcode/tcode-cua/plugin-runtime";
import {
  evaluateEffectiveComputerUseRuntime,
  toComputerUseRuntimeStatus,
  type ComputerUseRuntimeEvaluation,
} from "./plugins/computerUsePluginRuntime.js";
export { resolveEffectiveComputerUseRuntime } from "./plugins/computerUsePluginRuntime.js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  createNodeProviderRuntimePathEnv,
  NodeModelSelectionConfigRepository,
  PERSONAL_PROVIDER_CONFIG_FILE_NAME,
  HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME,
} from "@tcode/provider-node";
import {
  getAppConfigDir as resolveAppConfigDir,
  getCredentialsFilePath,
  getDataBaseDir,
  getTCodeDataRootDir,
} from "./paths.js";
export {
  HubClientControlSupervisor,
  type HubClientControlOptions,
  type HubControlSyncResult,
} from "./hub-control/hubClientControl.js";
import {
  buildLocalMediaPreviewUrl,
  DEFAULT_APP_TOOL_SEARCH_MODE,
  isRemoteWorkspaceIdentity,
  type ProviderProvisioningTrigger,
} from "@tcode/shared";

export {
  materializeTCodeBuiltinProviderConfig,
  TCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV,
} from "@tcode/provider-node";

export { createFileService } from "./file/fileService.js";
export {
  attributeHostProcessTree,
  createProcessResourceSampler,
  createProcessResourceTableReader,
  type HostResourceUsageAgent,
  type ProcessResourceSample,
  type ProcessResourceSampler,
} from "./process/processResourceSampler.js";
export { createMediaPreviewService } from "./media-preview/mediaPreview.js";
export type { CreateFileServiceOptions } from "./file/fileService.js";
export {
  defaultWorkspaceFileSearchFilter,
  type WorkspaceFileSearchDecision,
  type WorkspaceFileSearchEntry,
  type WorkspaceFileSearchFilter,
} from "./file/workspaceFileMentionFilter.js";
export {
  createFsFaultInjector,
  getProcessFsFaultInjector,
  maybeThrowInjectedFsFault,
  parseFsFaultRulesFromEnvValue,
  resetProcessFsFaultInjectorForTests,
  setFsFaultInjectorForTests,
  TCODE_E2E_FS_FAULTS_ALLOW_ENV,
  TCODE_E2E_FS_FAULTS_ENV,
} from "./fs/fsFaultInjection.js";
export type {
  FsFaultCheckInput,
  FsFaultHit,
  FsFaultInjector,
  FsFaultOperation,
  FsFaultRuleConfig,
  InjectedFsFaultError,
} from "./fs/fsFaultInjection.js";
export {
  setDataBaseDir,
  getDataBaseDir,
  getTCodeDataRootDir,
  getConversationWorkspaceDir,
  getAppConfigDir,
  getCredentialsFilePath,
  getExportLogStageDir,
  getExportLogDir,
  getGitCheckpointIndexRootDir,
  copyDataDirectory,
  validateDataBaseDirTarget,
  TCODE_WINDOWS_APP_INSTALL_DIR_ENV,
} from "./paths.js";
export { createGitService } from "./git/gitService.js";
export { GitCommitMessageGenerator } from "./git/gitCommitMessageGenerator.js";
export { createGitCheckpointService } from "./git/gitCheckpointService.js";
export { createSystemService } from "./system/systemService.js";
export { listSSHConfigAliasesFromLocalConfig } from "./system/sshConfigAlias.js";
export { createTerminalService } from "./terminal/terminalService.js";
export {
  createSettingService,
  createSettingServiceWithMigrations,
} from "./setting/settingService.js";
export { createCredentialService } from "./credential/credentialService.js";
export { createBroadcastService } from "./broadcast/broadcastService.js";
export { createTCodeAgentService } from "./tcode-agent/tcodeAgentService.js";
export type {
  PluginUserOptionsReader,
  TCodeAgentPluginUserOptionsResult,
  TCodeAgentReadPluginUserOptionsParams,
} from "./tcode-agent/pluginHostQueriesClient.js";
export { createTCodeTaskServiceAdapter } from "./tcode-agent/tcodeTaskServiceAdapter.js";
export { createTCodeSessionService } from "./tcode-session/tcodeSessionService.js";
export {
  resolveDefaultTCodeAgentCommand,
  TCodeAgentProcessManager,
} from "./tcode-agent/tcodeAgentProcessManager.js";
export type {
  TCodeAgentCommand,
  TCodeAgentCommandResolver,
  TCodeAgentCommandResolverContext,
  TCodeAgentProcessManagerOptions,
} from "./tcode-agent/tcodeAgentProcessManager.js";
export { TCodeProtocolClient } from "./tcode-agent/tcodeProtocolClient.js";
export type { TCodeProtocolTransport } from "./tcode-agent/tcodeProtocolTransport.js";
export { TCodeStdioTransport } from "./tcode-agent/tcodeStdioTransport.js";
export {
  getTCodeStdioTapDevLogDir,
  readTCodeStdioTapDevState,
  setTCodeStdioTapDevEnabled,
} from "./tcode-agent/tcodeStdioTapDevConfig.js";
export type { TCodeStdioTapDevState } from "@tcode/shared";
export {
  createCuaHelperInstaller,
  requestHelperAccessibilityPermissionViaLaunchServices,
  requestHelperScreenRecordingPermissionViaLaunchServices,
} from "./cua-permission-broker/index.js";
export {
  canonicalizeCuaHelperInstallerOptions,
  createCanonicalCuaHelperInstaller,
  normalizeCuaHelperArch,
  normalizeCuaHelperArchs,
} from "./cua-permission-broker/cuaHelperInstaller.js";
export type {
  CuaHelperInstaller,
  CuaHelperInstallerOptions,
} from "./cua-permission-broker/index.js";
export { createFileWatcherService } from "./fileWatcher/fileWatcherService.js";
export { ensureDeviceMid } from "./device/deviceMid.js";
export type { EnsureDeviceMidOptions } from "./device/deviceMid.js";
export { createTelemetryCore, ensureTelemetryDeviceMid } from "./telemetry/telemetryCore.js";
export type { EnsureTelemetryDeviceMidOptions } from "./telemetry/telemetryCore.js";
export type { AccountRequestAuthResolver } from "./model-provider/accountRequestAuthService.js";
export { importLegacyPersonalProviderConfig } from "./model-provider/legacyPersonalProviderConfigImporter.js";
export {
  createProviderConfigRuntime,
  ProviderConfigRuntime,
} from "./model-provider/providerConfigRuntime.js";
export type { ProviderConfigRuntimeOptions } from "./model-provider/providerConfigRuntime.js";
export {
  createProviderRuntime,
  createProviderRuntimeFromConfigRuntime,
  EmptyAccountProviderConfigSource,
  ProviderRuntime,
} from "./model-provider/providerRuntime.js";
export type {
  ProviderRuntimeDependencies,
  ProviderRuntimeOptions,
} from "./model-provider/providerRuntime.js";
export {
  createProviderProvisioningSource,
  listProviderProvisioningCredentialKeys,
  resolveCredentialFilePath,
  type ProviderProvisioningSource,
  type ProviderProvisioningSourceOptions,
} from "./model-provider/providerProvisioningSource.js";
export {
  createProviderProvisioningTarget,
  type ProviderProvisioningTargetOptions,
} from "./model-provider/providerProvisioningTarget.js";
export {
  createModelSelectionService,
  createProviderSettingsService,
  IModelSelectionService,
  IProviderSettingsService,
} from "./model-provider/providerFacadeServices.js";
export { createAccountRequestAuthService } from "./model-provider/accountRequestAuthService.js";
export type { IAccountRequestAuthService } from "./model-provider/accountRequestAuthService.js";
export { createUsageStatsService } from "./usage-stats/usageStatsService.js";
// Storage：service 与 adapters 工厂；desktop host 负责组装（Worker runner 在 desktop 包内）
export { createStorageService } from "./storage/app/storageService.js";
export type {
  FsCleanerPort as StorageFsCleanerPort,
  RootsResolverPort as StorageRootsResolverPort,
  ScanRunnerPort as StorageScanRunnerPort,
  StorageScanProgress,
  StorageScanRunRequest,
} from "./storage/app/ports.js";
export { createFsStorageCleaner } from "./storage/adapters/fsCleaner.js";
export {
  createStorageRootsResolver,
  resolveStorageRoots,
} from "./storage/adapters/rootsResolver.js";
export { createFsVolumeProbe } from "./storage/adapters/volumeProbe.js";
export { runStorageScan } from "./storage/adapters/inProcessScanRunner.js";
export { createClientConfigService } from "./client-config/clientConfigService.js";
export { createClientScenesService } from "./client-scenes/clientScenesService.js";
export { createSkillsService } from "./skills/skillsService.js";
export { createSkillSyncService } from "./skill-sync/skillSyncService.js";
export { createMcpSyncService } from "./mcp-sync/mcpSyncService.js";
export { createPluginSyncService } from "./plugin-sync/pluginSyncService.js";
export { createPluginsService } from "./plugins/pluginsService.js";
export { createPluginManagementService } from "./plugins/pluginManagementService.js";
export { createSubagentsService } from "./subagents/subagentsService.js";
export { createCommandsService } from "./commands/commandsService.js";
export { createHooksService } from "./hooks/hooksService.js";
export { createMemoryService } from "./memory/memoryService.js";
export { createSettingsSyncService } from "./settings-sync/settingsSyncService.js";
export {
  createConfigBackupService,
  createUnsupportedConfigBackupService,
} from "./config-backup/configBackupService.js";
export { createLocalPromptAttachmentTransferService } from "./prompt-attachment-transfer/promptAttachmentTransferService.js";
export {
  createLocalConversationShareArtifactSource,
  createRemoteConversationShareArtifactSource,
} from "./conversation-share/conversationShareArtifactSource.js";
export { createNodeApiClient, NodeApiClient } from "./providers/api/nodeApiClient.js";
export {
  createHostApiNetworkTransport,
  type HostApiNetworkTransport,
} from "./providers/api/nodeApiNetwork.js";
export {
  buildRuntimeProcessEnvPatch,
  captureLoginShellEnvSnapshot,
  normalizeRuntimeProcessEnv,
  prepareRuntimeProcessEnvPatch,
} from "./runtime-tools/runtimeCommandEnv.js";

// 定时任务管理与 scheduler 共用同一套 node-only 存储和 cron 语义。
export {
  AutomationRepo,
  DISPATCH_RETRY_BASE_MS,
  DISPATCH_RETRY_CAP_MS,
  DISPATCH_MAX_ATTEMPTS,
  CLAIM_STALE_MS,
  computeRetryAt,
} from "./session/automationRepo.js";
export { AutomationService, InvalidCronExprError } from "./session/automationService.js";
// 闲时任务与 automation 同库不同表；类型/常量全独立。
export { OffPeakTaskRepo, OFF_PEAK_CLAIM_STALE_MS } from "./session/offPeakTaskRepo.js";
// host 域终态回填 files_changed 复用现有 task diff 汇总。
export { buildTaskChangeSummary } from "./session/taskChangeSummary.js";
export { createServiceLogger } from "./logger/serviceLogger.js";
export {
  buildOfficialMcpAuthHeaders,
  createOfficialMcpAuthHeadersResolver,
  resolveOfficialMcpCredentials,
} from "./official-mcp/officialMcpCredentials.js";
export {
  computeAutomationNextRunAt,
  computeNextRunAt,
  computeScheduleRuleNextRunAt,
  isOneShotAutomation,
  isValidCronExpr,
} from "./session/automationCron.js";

import { ServiceCollection } from "./collection.js";
import { IFileService } from "./file/file.js";
import { IMediaPreviewService } from "./media-preview/mediaPreview.js";
import { IGitService } from "./git/git.js";
import { IGitCheckpointService } from "./git/gitCheckpoint.js";
import { ISystemService } from "./system/system.js";
import { ITerminalService } from "./terminal/terminal.js";
import { ISettingService } from "./setting/setting.js";
import { IOnboardingRecordService } from "./onboarding/onboardingRecord.js";
import { ICredentialService } from "./credential/credential.js";
import { IBroadcastService } from "./broadcast/broadcast.js";
import { ITCodeTaskService } from "./session/tcodeTaskService.js";
import { ITCodeAgentService } from "./tcode-agent/tcodeAgent.js";
import type { CuaOperationStateReporter } from "./tcode-agent/cuaOperationTurnTracker.js";
import type { BrowserAmbientContextExecutor } from "./tcode-agent/tcodeAgentBrowserAmbientContext.js";
import { ITCodeSessionService } from "./tcode-session/tcodeSession.js";
import {
  createUnsupportedConversationShareService,
  IConversationShareService,
  type IConversationShareService as IConversationShareServiceType,
} from "./conversation-share/conversationShare.js";
import {
  ConversationShareService,
  conversationShareConnectionScopeFactory,
} from "./conversation-share/conversationShareService.js";
import { createLocalConversationShareArtifactSource } from "./conversation-share/conversationShareArtifactSource.js";
import { createConversationShareDeviceTokenProvider } from "./conversation-share/conversationShareDeviceToken.js";
import { ConversationShareHttpClient } from "./conversation-share/conversationShareHttpClient.js";
import { IFileWatcherService } from "./fileWatcher/fileWatcher.js";
import { IUsageStatsService } from "./usage-stats/usageStats.js";
import { IClientScenesService } from "./client-scenes/clientScenes.js";
import { ISkillsService } from "./skills/skills.js";
import { ISkillSyncService } from "./skill-sync/skillSync.js";
import { IMcpSyncService } from "./mcp-sync/mcpSync.js";
import { IPluginSyncService } from "./plugin-sync/pluginSync.js";
import { IPluginsService } from "./plugins/plugins.js";
import { IPluginManagementService } from "./plugins/pluginManagement.js";
import { ISubagentsService } from "./subagents/subagents.js";
import { ICommandsService } from "./commands/commands.js";
import { IHooksService } from "./hooks/hooks.js";
import { IMemoryService } from "./memory/memory.js";
import { ISettingsSyncService } from "./settings-sync/settingsSync.js";
import { IPromptAttachmentTransferService } from "./prompt-attachment-transfer/promptAttachmentTransfer.js";
import { createFileService } from "./file/fileService.js";
import { createMediaPreviewService } from "./media-preview/mediaPreview.js";
import type { WorkspaceFileSearchFilter } from "./file/workspaceFileMentionFilter.js";
import { createGitService } from "./git/gitService.js";
import { GitCommitMessageGenerator } from "./git/gitCommitMessageGenerator.js";
import { createGitCheckpointService } from "./git/gitCheckpointService.js";
import { createSystemService } from "./system/systemService.js";
import { createTerminalService } from "./terminal/terminalService.js";
import { createSettingServiceWithMigrations } from "./setting/settingService.js";
import { createOnboardingRecordService } from "./onboarding/onboardingRecordService.js";
import { createObservableSettingService } from "./setting/observableSettingService.js";
import { createCredentialService } from "./credential/credentialService.js";
import { createBroadcastService } from "./broadcast/broadcastService.js";
import {
  createTCodeAgentService,
  getInProcessPluginUserOptionsReader,
} from "./tcode-agent/tcodeAgentService.js";
import type { PluginUserOptionsReader } from "./tcode-agent/pluginHostQueriesClient.js";
export { createWindowHostExtensions, type WindowHostExtensions } from "./extensions/node.js";
import type { TCodeAgentCommandResolver } from "./tcode-agent/tcodeAgentProcessManager.js";
import { buildAgentTelemetrySpawnEnv } from "./tcode-agent/agentTelemetryEnv.js";
import { resolveTCodeAgentPresentationSurface } from "./tcode-agent/tcodeAgentPresentationSurface.js";
import { createTCodeTaskServiceAdapter } from "./tcode-agent/tcodeTaskServiceAdapter.js";
import { createTCodeSessionService } from "./tcode-session/tcodeSessionService.js";
import { createTCodeTaskIndexSyncer } from "./tcode-agent/tcodeTaskIndexSyncer.js";
import { TaskIndexRepo } from "./session/taskIndexRepo.js";
import type { SessionMessageSendRequested } from "#src/session/sessionMailbox.js";
import { createFileWatcherService } from "./fileWatcher/fileWatcherService.js";
import { readLegacyTCodeConfigProviders } from "./model-provider/legacyTCodeConfigProviderReader.js";
import { createProviderConfigRuntime } from "./model-provider/providerConfigRuntime.js";
import {
  createProviderRuntimeFromConfigRuntime,
  type ProviderRuntime,
} from "./model-provider/providerRuntime.js";
import {
  IModelSelectionService,
  IProviderSettingsService,
} from "./model-provider/providerFacadeServices.js";
import { createProviderSettingsConnectivityTester } from "./model-provider/providerSettingsConnectivity.js";
import {
  createProviderProvisioningSource,
  listProviderProvisioningCredentialKeys,
  type ProviderProvisioningSource,
} from "./model-provider/providerProvisioningSource.js";
import { createProviderProvisioningTarget } from "./model-provider/providerProvisioningTarget.js";
import { IProviderProvisioningTargetService } from "./model-provider/providerProvisioning.js";
import type { IAccountRequestAuthService } from "./model-provider/accountRequestAuthService.js";
import { createUsageStatsService } from "./usage-stats/usageStatsService.js";
import { createClientConfigService } from "./client-config/clientConfigService.js";
import { createHubServerControl } from "./hub-control/hubServerControl.js";
import { IHubMessagesService } from "./hub-control/hubMessages.js";
import { IClientConfigService } from "./client-config/clientConfig.js";
import { createClientScenesService } from "./client-scenes/clientScenesService.js";
import { createSkillsService } from "./skills/skillsService.js";
import { createSkillSyncService } from "./skill-sync/skillSyncService.js";
import { createMcpSyncService } from "./mcp-sync/mcpSyncService.js";
import { createPluginSyncService } from "./plugin-sync/pluginSyncService.js";
import { createPluginsService } from "./plugins/pluginsService.js";
import { createPluginManagementService } from "./plugins/pluginManagementService.js";
import { createSubagentsService } from "./subagents/subagentsService.js";
import { createCommandsService } from "./commands/commandsService.js";
import { createHooksService } from "./hooks/hooksService.js";
import { createMemoryService } from "./memory/memoryService.js";
import { createSettingsSyncService } from "./settings-sync/settingsSyncService.js";
import { createConfigBackupService } from "./config-backup/configBackupService.js";
import { IConfigBackupService } from "./config-backup/configBackup.js";
import { createLocalPromptAttachmentTransferService } from "./prompt-attachment-transfer/promptAttachmentTransferService.js";
import { createNodeApiClient } from "./providers/api/nodeApiClient.js";
import {
  createHostApiNetworkTransport,
  type HostApiNetworkTransport,
} from "./providers/api/nodeApiNetwork.js";
import type {
  RuntimeProcessLifecycleReporter,
  RuntimeTaskReporter,
} from "#src/process/runtimeProcessLifecycle.js";
import { initializeRuntimeProcessEnv } from "./runtime-tools/runtimeCommandEnv.js";
import {
  buildAgentEndpointOriginEnv,
  buildAgentRuntimeEnv,
} from "./runtime-tools/agentProxyEnv.js";
import { ensureAppCaCert } from "./runtime-tools/appCaCert.js";
import {
  buildHelperOpenArgs,
  isCuaLocalDevelopmentRuntime,
  parseWindowsGhostSessionEvent,
} from "@tcode/tcode-cua/broker/server";
import { mintBrokerSocketPath } from "@tcode/tcode-cua/broker";
import { createServiceLogger, type ServiceLogger } from "#src/logger/serviceLogger.js";
import { createOfficialMcpAuthHeadersResolver } from "./official-mcp/officialMcpCredentials.js";
import {
  BROKER_SOCKET_ENV,
  BROKER_UNAVAILABLE_ENV,
  pendingCuaProductHelperRecoveryGeneration,
  commitCuaProductHelperRecoveryGeneration,
  createCuaPipSessionService,
  createCuaProductMcpServerResolver,
  createProductCuaHelperHost,
  CuaHelperLifecycleManager,
  hasCuaProductHelperAgentEnvUnavailable,
  ICuaPermissionService,
  ICuaPipSessionService,
  isCuaHelperError,
  isOfficialCuaPluginEnabledForWorkspace,
  isPotentialTCodeCuaAgentMcpServer,
  isScreenCaptureProbeSuccess,
  markCuaProductHelperAgentEnvUnavailable,
  reapOrphanedHelpers,
  shouldRunCuaScreenCaptureProbe,
  waitForCuaHelperStartup,
  type CuaHelperHost,
  type CuaHelperTransportHandle,
  type CuaHelperTransportRestartOptions,
  type CuaHelperTransportRestartResult,
  type ManagedCuaProductHelperHost,
  type CuaProductMcpServerResolver,
  type CuaProductMcpServerResolverContext,
  type CuaPermissionRestartOptions,
  type CuaPermissionRestartResult,
  type CuaPermissionState,
  type CuaPermissionStatusQueryOptions,
  type CuaPermissionStatusResult,
} from "#src/cua-permission-broker/index.js";
import {
  resolveWindowsCuaRuntime,
  WindowsCuaDevRuntimeResolutionError,
  type WindowsCuaRuntime,
} from "#src/cua-permission-broker/windowsCuaDevRuntime.js";
import { createCanonicalCuaHelperInstaller } from "./cua-permission-broker/cuaHelperInstaller.js";
import { WindowsCuaHelperHost } from "#src/cua-permission-broker/windowsCuaDevHelperHost.js";
import { DEV_HELPER_APP_NAME, HELPER_APP_NAME } from "@tcode/tcode-cua/broker/helperConstants";
import { resolveBrokerSocketPath } from "@tcode/tcode-cua/broker/socketPath";
import {
  DEFAULT_TCODE_MODEL_CONTEXT_BUDGET_STRATEGY,
  formatLogPrefix,
  type ServiceAuthorityMode,
  resolveRuntimeTCodeEndpointOrigin,
  isTCodeCuaMcpCommand,
  isTCodeCuaMcpPackageArg,
  isTCodeCuaInternalFeatureEnabled,
  TCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY,
  type TCodeAutomation,
  type TCodeAutomationRun,
  getCapturedTCodeAgentTelemetryEnv,
  TCODE_DESKTOP_CONTEXT_PROMPT_ENABLED_ENV,
  buildRuntimeTCodeApiUrl,
} from "@tcode/shared";

// 这些 conversation-share 实现依赖 Node 文件系统；仅通过 @tcode/services/node 暴露，
// 防止 browser-safe 根入口把 node:* 依赖带进 renderer。
export {
  ConversationShareService,
  ConversationShareHttpClient,
  conversationShareConnectionScopeFactory,
  createConversationShareDeviceTokenProvider,
};

interface ServiceWithDisposeAll {
  disposeAll: () => void;
}

interface ServiceWithDisposeAllAndWait {
  disposeAllAndWait: () => Promise<void>;
}

const CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS = 30_000;
// Cold-start budget: the Helper's first cold launch (large Node SEA + first-time Gatekeeper/notarization
// assessment) routinely exceeds the old 5s health budget; warm it is <1s. Give the cold path
// plenty of headroom. Runs off the agent-spawn critical path (see buildCuaProductHelperAgentEnv).
const CUA_HELPER_HEALTH_TIMEOUT_MS = 30_000;
// 有界 spawn grace：给正常的签名 Helper 冷启动一个短暂但现实的就绪窗口。实机上
// Gatekeeper + SEA 启动通常需要 300–500ms，旧 250ms 会把健康首启误判为 BROKER_UNAVAILABLE。
// 1s 后仍未就绪才 fail-closed，后台 startup 继续收敛；不会等待完整的 30s health budget。
// helper 随后 ready 时由 reconcileRecoveredHelper 只清理后续 spawn admission marker，绝不触碰
// 已有 Agent。绝不照搬 feat 的 10s caller wait。
const CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS = 1_000;

type DefaultCuaProductHelper = {
  host: ManagedCuaProductHelperHost;
  macPermissionHost?: CuaHelperHost;
  resolver: CuaProductMcpServerResolver;
};

type ManagedDefaultCuaProductHelper = {
  helper: DefaultCuaProductHelper;
  runtimeFingerprint?: string;
  seedContext?: CuaProductMcpServerResolverContext;
};

const cuaProductHelperAgentEnvRetryAt = new WeakMap<Pick<CuaHelperHost, "start">, number>();
const cuaProductHelperTrackedStart = new WeakMap<Pick<CuaHelperHost, "start">, Promise<unknown>>();
/**
 * 本次 startup 期间有 agent 消费过 reservation（拿了 Helper 尚未就绪时预留的 tuple）。
 *
 * 撤销路径不可省：那些 spawn 是**成功返回**的，从未进过 catch，所以 startup 最终失败时
 * 没有任何既有机制会把它们标记为需要重新 spawn。这里补上 mark，让后续 spawn 在 Helper
 * 不可用时继续 fail-closed；Helper ready 后只清理 marker，不回收已有 Agent。
 */
const cuaProductHelperReservedSpawns = new WeakSet<Pick<CuaHelperHost, "start">>();
/** Agent 已消费 Windows transport_ready tuple；full startup 后续失败时仍保留既有 Agent。 */
const cuaProductHelperTransportSpawns = new WeakSet<Pick<CuaHelperHost, "start">>();

function trackCuaProductHelperStartup(
  host: Pick<CuaHelperHost, "start">,
  startup: Promise<unknown>,
): void {
  if (cuaProductHelperTrackedStart.get(host) === startup) return;
  cuaProductHelperTrackedStart.set(host, startup);
  void startup.then(
    () => {
      cuaProductHelperAgentEnvRetryAt.delete(host);
      cuaProductHelperReservedSpawns.delete(host);
      cuaProductHelperTransportSpawns.delete(host);
      if (cuaProductHelperTrackedStart.get(host) === startup) {
        cuaProductHelperTrackedStart.delete(host);
      }
    },
    () => {
      // The caller may already have timed out while the shared 30s startup continued. Its eventual
      // failure must still establish backoff; otherwise every new task immediately repeats install/
      // launch/health work during a persistent failure.
      cuaProductHelperAgentEnvRetryAt.set(host, Date.now() + CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS);
      if (cuaProductHelperReservedSpawns.delete(host)) {
        // 有 Agent 拿着预留 tuple 而 Helper 最终没起来 → 仅标记后续 spawn fail-closed，
        // 不反向销毁已有 Agent。
        markCuaProductHelperAgentEnvUnavailable(host);
      }
      if (cuaProductHelperTransportSpawns.delete(host)) {
        markCuaProductHelperAgentEnvUnavailable(host);
      }
      if (cuaProductHelperTrackedStart.get(host) === startup) {
        cuaProductHelperTrackedStart.delete(host);
      }
    },
  );
}

function hasDisposeAll(instance: unknown): instance is ServiceWithDisposeAll {
  return (
    typeof instance === "object" &&
    instance !== null &&
    "disposeAll" in instance &&
    typeof (instance as { disposeAll?: unknown }).disposeAll === "function"
  );
}

function hasDisposeAllAndWait(instance: unknown): instance is ServiceWithDisposeAllAndWait {
  return (
    typeof instance === "object" &&
    instance !== null &&
    typeof (instance as { disposeAllAndWait?: unknown }).disposeAllAndWait === "function"
  );
}

interface ManagedCuaHelperHostDispose {
  stop(): Promise<void>;
}

// 默认 Computer Use Helper 是长生命周期的独立 TCC 授权进程（持 broker socket + Accessibility/Screen Recording）。
// 它不是 IPC 服务，不进 ServiceCollection 的 disposeAll 列表，但 host 释放时必须显式终止它，否则会以
// 已授权主体常驻、甚至在 services 重建时再起一个 → 多实例/孤儿/权限主体泄漏。用与 ServiceCollection 绑定
// 的 WeakMap 侧表登记，dispose 时统一终止（best-effort，不阻断其它资源回收）。
const managedCuaHelperHosts = new WeakMap<ServiceCollection, ManagedCuaHelperHostDispose>();
const providerRuntimes = new WeakMap<ServiceCollection, ProviderRuntime>();
const hubServerControls = new WeakMap<
  ServiceCollection,
  ReturnType<typeof createHubServerControl>
>();
const providerProvisioningSources = new WeakMap<ServiceCollection, ProviderProvisioningSource>();
const providerProvisioningTriggerDisposers = new WeakMap<
  ServiceCollection,
  readonly (() => void)[]
>();
// TaskIndexRepo / OffPeakTaskRepo 等各自持有 tasks-index.sqlite 的连接句柄；
// dispose 链必须统一关闭：Windows 上句柄悬着会让宿主回收后临时目录 rm 撞 EBUSY
// （stdioDesktopPresentationSurface 单测稳定复现），Linux 的 unlink-while-open 语义掩盖了泄漏。
// 与其它侧表一样按 ServiceCollection 登记并在 dispose 时统一 close。
const sharedSqliteRepos = new WeakMap<ServiceCollection, ReadonlyArray<{ close(): void }>>();
/** Local Host 进程内能力；官方账号鉴权已下线，始终为空。 */
export function getAccountRequestAuthService(
  _services: ServiceCollection,
): IAccountRequestAuthService | undefined {
  return undefined;
}

/** Local Host 进程内的 Provisioning Source；不会把凭据通过通用 RPC 暴露给 Renderer。 */
export function getProviderProvisioningSource(
  services: ServiceCollection,
): ProviderProvisioningSource | undefined {
  return providerProvisioningSources.get(services);
}

const pluginUserOptionsReaders = new WeakMap<ServiceCollection, PluginUserOptionsReader>();

/**
 * Local Host 进程内：扩展 settings 能力读本插件 user 层有效值（含敏感值，docs/plugins/extension-host.md
 * §16.7）。不登记为服务、不挂在任何服务对象上，所以不会随 ServiceCollection 暴露到任何 RPC 频道。
 */
export function getPluginUserOptionsReader(
  services: ServiceCollection,
): PluginUserOptionsReader | undefined {
  return pluginUserOptionsReaders.get(services);
}

const managedHostApiNetworkTransports = new WeakMap<ServiceCollection, HostApiNetworkTransport>();

export function registerManagedCuaHelperHostForDispose(
  services: ServiceCollection,
  host: ManagedCuaHelperHostDispose,
): void {
  managedCuaHelperHosts.set(services, host);
}

export function registerHostApiNetworkTransportForDispose(
  services: ServiceCollection,
  transport: HostApiNetworkTransport,
): void {
  managedHostApiNetworkTransports.set(services, transport);
}

export function shouldEnableDefaultCuaProductHelper(
  options: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
  } = {},
): boolean {
  // CUA 已随正式版默认开启（isTCodeCuaInternalFeatureEnabled 默认 ON，仅显式 0/false/off 关闭；2026-08 注释更正——旧注释称默认关闭已过期）。显式开启后 macOS 使用既有产品 Helper，Windows 使用安装包内 runtime；
  // 两端都保持按需启动。关闭时不创建 host、不探测资源、不产生子进程或权限提示。
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  if (platform === "win32") return true;
  if (!isTCodeCuaInternalFeatureEnabled(env)) return false;
  return platform === "darwin";
}

/**
 * 是否在当前 host 创建默认 CUA product Helper。Computer Use Helper 只能由**桌面本地** authority 创建：
 * - desktop-attached-remote 与 standalone-server 都绝不自动创建，避免远端 workspace 在错误的
 *   host 上启动 Helper，破坏 shared-host attachment 与权限边界；
 * - 已显式注入 resolver 时不重复创建。
 * 平台/环境层面的启用与否另由 shouldEnableDefaultCuaProductHelper 决定。
 */
export function shouldCreateDefaultCuaProductHelper(opts: {
  serviceAuthorityMode?: ServiceAuthorityMode;
  hasRemoteWorkspaceIdentity?: boolean;
  hasInjectedResolver: boolean;
  hasBuiltInCuaPlugin: boolean;
}): boolean {
  return (
    opts.hasBuiltInCuaPlugin &&
    opts.serviceAuthorityMode === "desktop-local" &&
    !opts.hasRemoteWorkspaceIdentity &&
    !opts.hasInjectedResolver
  );
}

export function shouldUseCuaPermissionService(opts: {
  platform?: NodeJS.Platform;
  cuaEnabled: boolean;
}): boolean {
  return (opts.platform ?? process.platform) === "darwin" && opts.cuaEnabled;
}

export function shouldRetainDefaultCuaProductHelper(): boolean {
  // CUA 开关只门控后续 Agent admission；已创建的 Helper 只在 Host/App dispose 时停止。
  return true;
}

export function shouldEnableCuaOperationStateReporter(opts: {
  serviceAuthorityMode?: ServiceAuthorityMode;
  hasReporter: boolean;
}): boolean {
  // CUA 操作状态属于物理桌面投影；远端 workspace/server 不得把自己的 turn 投影到本机屏幕。
  return opts.hasReporter && opts.serviceAuthorityMode === "desktop-local";
}

export async function runCuaScreenCaptureReadinessProbe(
  host: Pick<CuaHelperHost, "queryScreenCaptureProbe">,
  screenRecording: "granted" | "denied" | "unknown",
  queryOptions?: CuaPermissionStatusQueryOptions,
): Promise<boolean> {
  if (!shouldRunCuaScreenCaptureProbe(screenRecording, queryOptions)) {
    return false;
  }
  try {
    return isScreenCaptureProbeSuccess(await host.queryScreenCaptureProbe());
  } catch {
    return false;
  }
}

/**
 * Screen Recording 的展示态取值：优先短命 Helper 读到的 TCC 真值，拿不到才沿用常驻 Helper 的报告。
 *
 * 为什么不能直接信常驻 Helper：macOS 撤销 Screen Recording 对**已运行进程**不生效 ——
 * 进程在退出前保留已获得的录屏能力，`CGPreflightScreenCaptureAccess()` 也继续返回撤销前的值。
 * 于是用户在系统设置里关掉授权后，常驻 broker Helper 会一直报 granted 直到它自己重启，
 * 设置页跟着显示「已授权」；而下一次 Helper 重启 CUA 就真的不可用了。
 * 授予方向同样陈旧：刚授权完常驻 Helper 仍可能报 denied。
 *
 * fail-open 是刻意的：预检失败（open 失败 / 超时 / 结果不合法）时沿用报告值，
 * 不比不做预检更糟。硬报 denied 会把已授权用户推进一次无意义的授权引导。
 */
export async function resolveCuaScreenRecordingState(
  host: Pick<CuaHelperHost, "queryScreenRecordingPreflight">,
  reported: "granted" | "denied" | "unknown",
): Promise<"granted" | "denied" | "unknown"> {
  // unknown 表示连 CGPreflight 符号都没拿到（macOS 10.15 前）。预检跑的是同一个 native 调用，
  // 换个进程也只会得到 unknown，不值得花一次 LaunchServices 冷启。
  if (reported === "unknown") return reported;
  try {
    return (await host.queryScreenRecordingPreflight()) ?? reported;
  } catch {
    return reported;
  }
}

export function createDynamicCuaProductMcpServerResolver(options: {
  isPluginEnabled: (context?: CuaProductMcpServerResolverContext) => boolean | Promise<boolean>;
  getResolver: (
    context?: CuaProductMcpServerResolverContext,
  ) => CuaProductMcpServerResolver | undefined | Promise<CuaProductMcpServerResolver | undefined>;
  isResolverCurrent?: (
    resolver: CuaProductMcpServerResolver,
    context?: CuaProductMcpServerResolverContext,
  ) => boolean;
  failOnStale?: boolean;
}): CuaProductMcpServerResolver {
  return {
    async resolveMcpServers(servers, context) {
      if (!(await options.isPluginEnabled(context))) return servers;
      const resolver = await options.getResolver(context);
      if (!resolver) return servers;
      const resolved = await resolver.resolveMcpServers(servers, context);
      // delegate 可能跨过 Helper start/health await；dispose 在等待中置 terminal 时，不能把旧代际
      // 刚注入的 socket/token 交给晚到 Agent。移除 CUA candidate，保持其它 MCP 原样。
      if (options.isResolverCurrent?.(resolver, context) === false) {
        if (options.failOnStale) throw new Error("电脑控制插件或宿主已变化，请重新发起任务");
        return servers?.filter((server) => !isPotentialTCodeCuaAgentMcpServer(server));
      }
      return resolved;
    },
    async restart() {
      // 委托到底层真实 resolver（由 ICuaPermissionService.restartHelper 经此调用）。
      const resolver = await options.getResolver();
      if (!resolver) {
        throw new Error("TCode Computer Use is not enabled (plugin off or not product mode).");
      }
      await resolver.restart();
    },
    async restartAfterPermissionGrant(onboardingSessionId) {
      // 授权完成后的 restart 必须保留 session id，才能复用底层的幂等与时序保障。
      const resolver = await options.getResolver();
      if (!resolver) {
        throw new Error("TCode Computer Use is not enabled (plugin off or not product mode).");
      }
      await resolver.restartAfterPermissionGrant(onboardingSessionId);
    },
    async reconcileRecoveredHelper() {
      // 恢复准入只委托仍启用且属于当前宿主的resolver；不启动另一套Helper或回收Agent。
      if (!(await options.isPluginEnabled())) return;
      const resolver = await options.getResolver();
      if (!resolver || options.isResolverCurrent?.(resolver) === false) return;
      await resolver.reconcileRecoveredHelper();
    },
  };
}

let orphanHelperReaperHasRun = false;

type CreateDefaultCuaProductHelperOptions = {
  // 转发给 resolver，restart 前用来判断是否有活跃 turn（见 cuaProductMcpResolver.ts）。
  // desktop-local agent service 会提供真实的 CUA turn 状态；其他调用方没有该状态时才回退为 false。
  hasActiveTurn?: () => boolean;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  resourcesPath?: string;
  arch?: NodeJS.Architecture;
  electronVersion?: string;
  resolveWindowsRuntime?: () => Promise<WindowsCuaRuntime>;
  pluginRoot?: string;
  windowsTransport?: Pick<CuaHelperTransportHandle, "socketPath" | "pluginAuthority">;
  onWindowsUnexpectedExit?: () => void;
  createMacHost?: () => CuaHelperHost;
  createWindowsHost?: (runtime: WindowsCuaRuntime) => ManagedCuaProductHelperHost;
};

/**
 * Windows 侧 Helper 宿主的懒解析包装：把「解析安装包运行时」推迟到首次 start()/checkHealth()，
 * 并把解析结果缓存（含 rejection）。
 *
 * resolveWindowsCuaRuntime 可能因 missing-native-addon、artifact-integrity-mismatch、
 * incompatible-runtime-manifest 等原因失败。若只向调用方抛错而没有诊断记录，设置页的
 * 「未加载」状态无法说明具体原因。因此在这里记录一条带 reason 的
 * error 日志，且因为 rejection 被缓存、日志挂在同一条 promise 链上，重复 start() 不会刷屏。
 * 载荷只有 reason/artifact/errorName/message：解析发生在 mint token 与命名管道之前，天然不含密钥。
 */
export function createWindowsCuaHelperHost(options: {
  resolveRuntime: () => Promise<WindowsCuaRuntime>;
  createHost: (runtime: WindowsCuaRuntime) => ManagedCuaProductHelperHost;
  logger?: ServiceLogger;
  reservedTransport?: Pick<CuaHelperTransportHandle, "socketPath" | "pluginAuthority">;
}): ManagedCuaProductHelperHost {
  let host: ManagedCuaProductHelperHost | undefined;
  let resolving: Promise<ManagedCuaProductHelperHost> | undefined;
  let stopped = false;
  let lifecycleEpoch = 0;
  let stopDrain: Promise<void> | undefined;
  const logResolutionFailure = (error: unknown): void => {
    if (!options.logger) return;
    const resolutionError =
      error instanceof WindowsCuaDevRuntimeResolutionError ? error : undefined;
    const artifact = resolutionError?.artifact;
    options.logger.error(undefined, "Windows CUA Helper runtime resolution failed", {
      reason: resolutionError?.reason ?? "unknown",
      ...(artifact ? { artifact } : {}),
      errorName: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message : String(error),
    });
  };
  const assertActive = (epoch: number): void => {
    if (stopped || epoch !== lifecycleEpoch) {
      throw new Error("Windows Computer Use Helper startup stopped");
    }
  };
  const getHost = async (epoch: number): Promise<ManagedCuaProductHelperHost> => {
    assertActive(epoch);
    if (host) return host;
    resolving ??= options
      .resolveRuntime()
      // catch 只包住 resolveRuntime 本身：下面 then 里的 assertActive 抛出是 stop() 竞态，不是解析失败，
      // 不能混进同一条诊断日志。
      .catch((error: unknown) => {
        logResolutionFailure(error);
        throw error;
      })
      .then((runtime) => {
        // stop() 会同步推进 epoch。运行时解析完成后必须再次检查，防止 dispose 返回后才构造并启动孤儿 Helper。
        assertActive(epoch);
        const nextHost = options.createHost(runtime);
        assertActive(epoch);
        host = nextHost;
        return nextHost;
      });
    const resolvedHost = await resolving;
    assertActive(epoch);
    return resolvedHost;
  };
  const withActiveHost = async <T>(
    operation: (activeHost: ManagedCuaProductHelperHost) => Promise<T>,
  ): Promise<T> => {
    const epoch = lifecycleEpoch;
    const activeHost = await getHost(epoch);
    assertActive(epoch);
    return operation(activeHost);
  };
  return {
    get running() {
      return host?.running ?? false;
    },
    get socketPath() {
      return host?.socketPath ?? null;
    },
    get pluginAuthority() {
      return host?.pluginAuthority ?? options.reservedTransport?.pluginAuthority ?? null;
    },
    async start() {
      return withActiveHost((activeHost) => activeHost.start());
    },
    async checkHealth(timeoutMs?: number) {
      return withActiveHost((activeHost) => activeHost.checkHealth(timeoutMs));
    },
    async publishSessionLifecycle(event, metadata) {
      // 终态清理只能使用已有Helper。即使插件刚关闭，也不能为清理启动或解析新一代。
      if (stopped || !host?.publishSessionLifecycle)
        return { applied: false, reason: "helper-unavailable" };
      return host.publishSessionLifecycle(event, metadata);
    },
    async waitForTransport(timeoutMs?: number) {
      return withActiveHost((activeHost) => {
        if (!activeHost.waitForTransport) {
          // 兼容旧注入 Host：没有两阶段接口时，完整 start handle 就是唯一可用 tuple。
          return activeHost.start().then((handle) => ({
            socketPath: handle.socketPath,
            pluginAuthority: handle.pluginAuthority,
          }));
        }
        return activeHost.waitForTransport(timeoutMs);
      });
    },
    async restart() {
      return withActiveHost((activeHost) => activeHost.restart());
    },
    async restartAfterCurrentStart() {
      return withActiveHost((activeHost) => activeHost.restartAfterCurrentStart());
    },
    async restartAfterCurrentStartPreservingTransport(
      restartOptions?: CuaHelperTransportRestartOptions,
    ): Promise<CuaHelperTransportRestartResult> {
      return withActiveHost((activeHost) => {
        if (activeHost.restartAfterCurrentStartPreservingTransport) {
          return activeHost.restartAfterCurrentStartPreservingTransport(restartOptions);
        }
        // 兼容旧注入 Host：wrapper 一旦暴露 preserving 接口，就必须代为提交 fresh-start
        // marker；否则 producer 会在新 tuple 已启动后判定 fail-closed 契约被破坏。
        restartOptions?.beforeFreshStart?.();
        return activeHost.restartAfterCurrentStart().then((handle) => ({ handle, reused: false }));
      });
    },
    async stop() {
      if (stopDrain) return stopDrain;
      stopped = true;
      lifecycleEpoch += 1;
      const pendingResolution = resolving;
      stopDrain = (async () => {
        // 等待已开始的解析落定，确保它观察到 terminal epoch；否则 dispose 之后仍可能晚到地启动 Helper。
        await pendingResolution?.catch(() => undefined);
        await host?.stop();
      })();
      return stopDrain;
    },
  };
}

export function createDefaultCuaProductHelper(
  options: CreateDefaultCuaProductHelperOptions,
): DefaultCuaProductHelper | undefined {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  if (!shouldEnableDefaultCuaProductHelper({ platform, env })) {
    return undefined;
  }
  const logger = createServiceLogger("cua-product-helper");
  // Best-effort, once per process: reap Helpers orphaned by prior sessions before minting a
  // fresh one. Complements the per-Helper launcher-pid watchdog (helperMain); the reaper never
  // throws, so it cannot block startup.
  if (platform === "darwin" && !orphanHelperReaperHasRun) {
    orphanHelperReaperHasRun = true;
    reapOrphanedHelpers({ logger, env });
  }
  let macPermissionHost: CuaHelperHost | undefined;
  let host: ManagedCuaProductHelperHost;
  if (platform === "darwin") {
    const bundledHelperAppPath = resolveBundledCuaHelperAppPath();
    if (!bundledHelperAppPath) {
      logger.error(
        undefined,
        "CUA product Helper is unavailable: packaged Resources path was not resolved",
      );
      return undefined;
    }
    macPermissionHost =
      options.createMacHost?.() ??
      createProductCuaHelperHost({
        logger,
        env: process.env,
        helperInstaller: createCanonicalCuaHelperInstaller({
          logger,
          env: process.env,
          bundledAppPath: bundledHelperAppPath,
        }),
        // 冲突解决原则：macOS 继续严格消费应用内置 Helper，不能退回下载源；
        // Windows 才走下方独立的安装包 runtime 解析链路。
        bundledHelperAppPath,
        // tolerate the Helper's cold first-launch instead of the 5s default.
        healthTimeoutMs: CUA_HELPER_HEALTH_TIMEOUT_MS,
        // producer product factory 统一固定 ghost cursor/PiP=true、background=false。
        // consumer 不再传伪动态 getter，避免两个仓库各保存一份产品策略。
      });
    host = macPermissionHost;
  } else {
    host = createWindowsCuaHelperHost({
      reservedTransport: options.windowsTransport,
      resolveRuntime:
        options.resolveWindowsRuntime ??
        (() =>
          resolveWindowsCuaRuntime({
            platform,
            env,
            pluginRoot: options.pluginRoot,
            resourcesPath: options.resourcesPath,
            arch: options.arch,
            electronVersion: options.electronVersion,
          })),
      createHost:
        options.createWindowsHost ??
        ((runtime) =>
          new WindowsCuaHelperHost({
            runtime,
            logger,
            onUnexpectedExit: options.onWindowsUnexpectedExit,
            ...(options.windowsTransport
              ? {
                  mintSocketPath: () => options.windowsTransport!.socketPath,
                  mintPluginAuthority: () => options.windowsTransport!.pluginAuthority,
                }
              : {}),
          })),
      logger,
    });
  }
  const resolver = createCuaProductMcpServerResolver(host, {
    hasActiveTurn: options.hasActiveTurn,
    ...(platform === "win32" && options.windowsTransport
      ? { windowsTransport: options.windowsTransport }
      : {}),
  });
  return {
    host,
    ...(macPermissionHost ? { macPermissionHost } : {}),
    resolver,
  };
}

export const TCODE_CUA_BUNDLED_HELPER_APP_PATH_ENV = "TCODE_CUA_BUNDLED_HELPER_APP_PATH";

export function resolveBundledCuaHelperAppPath(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const injectedPath = env[TCODE_CUA_BUNDLED_HELPER_APP_PATH_ENV]?.trim();
  if (injectedPath) {
    return injectedPath;
  }
  const resourcesPath = (
    process as NodeJS.Process & { resourcesPath?: string }
  ).resourcesPath?.trim();
  return resourcesPath ? join(resourcesPath, "cua-helper", HELPER_APP_NAME) : undefined;
}

export { isOfficialCuaPluginEnabledForWorkspace };

export function hasGlobalCliTCodeCuaServer(env: NodeJS.ProcessEnv = process.env): boolean {
  const home = env.HOME?.trim() || homedir();
  const configPath = join(home, ".tcode", "cli", "config.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(configPath, "utf8"));
  } catch {
    return false;
  }
  if (!isRecord(parsed)) return false;
  if (isRecord(parsed.features) && parsed.features.mcp === false) return false;
  if (!isRecord(parsed.mcp) || !isRecord(parsed.mcp.servers)) return false;
  return Object.entries(parsed.mcp.servers).some(([name, config]) =>
    isGlobalCliTCodeCuaServer(name, config),
  );
}

function isGlobalCliTCodeCuaServer(name: string, config: unknown): boolean {
  if (!isRecord(config)) return false;
  if (config.enabled === false) return false;
  if (typeof config.type === "string" && config.type !== "stdio") return false;
  if (name === "computer-use") return true;
  // 与 desktop/services resolver 和 CLI bootstrap 共用 @tcode/shared 的单一事实源，避免第三处
  // 判定漂移：git/.git/本地路径形态的 tcode-cua 若这里漏判，全局 CLI env 注入不会带 broker
  // socket/token，agent 会回退成 Python/uvx 自己持有 macOS TCC（违反 product broker 边界）。
  if (typeof config.command === "string" && isTCodeCuaMcpCommand(config.command)) {
    return true;
  }
  return (
    Array.isArray(config.args) &&
    config.args.some((arg) => typeof arg === "string" && isTCodeCuaMcpPackageArg(arg))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function buildCuaProductHelperAgentEnv(
  host:
    | (Pick<CuaHelperHost, "start"> &
        Partial<
          Pick<CuaHelperHost, "running" | "checkHealth" | "reservedTransport"> & {
            waitForTransport(timeoutMs?: number): Promise<CuaHelperTransportHandle>;
          }
        >)
    | undefined,
  logger = createServiceLogger("cua-product-helper"),
): Promise<Record<string, string>> {
  if (!host) return {};
  if (hasCuaProductHelperAgentEnvUnavailable(host)) {
    // marker 可能已过时：权限授予或后台冷启动完成后，Helper 已恢复，但内置插件尚未加载，
    // 没有新的 resolver 调用来清理 marker。历史上这会让第二次打开应用仍显示 0 tools。
    // 只做一次有界短探针：健康且故障代际未变时提交恢复并下发当前live tuple，否则fail-closed。
    // 此处和 reconcileRecoveredHelper 都只收敛后续 spawn 的 admission，不回收已有 Agent。
    if (host.running && host.checkHealth) {
      try {
        const recoveryGeneration = pendingCuaProductHelperRecoveryGeneration(host);
        await host.checkHealth(CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS);
        // 探针等待中可能出现新故障；只能提交探针前观察到且仍在运行的恢复代际。
        if (recoveryGeneration !== null && host.running) {
          commitCuaProductHelperRecoveryGeneration(host, recoveryGeneration);
        }
      } catch {
        // helper 仍在恢复（冷启动 / 轮换在途）——不阻塞，交给下一次 demand boundary。
      }
    }
    if (hasCuaProductHelperAgentEnvUnavailable(host)) {
      return {
        [BROKER_UNAVAILABLE_ENV]:
          "broker_unavailable: recovered Helper credentials are waiting for a future spawn",
      };
    }
  }
  const retryAt = cuaProductHelperAgentEnvRetryAt.get(host);
  // 非阻塞设计（用户硬约束）：spawn 绝不卡在冷启动上。warm helper（host.running）走快速
  // checkHealth（1s 上限，健康 helper 毫秒级返回；只有病态 helper 才吃满，可接受）；cold helper
  // 已有安全预留时立即返回，否则走有界 1s deadline race，超时且无预留才 fail-closed 到
  // BROKER_UNAVAILABLE，后台共享 startup 继续收敛。resolver 会在后续 request boundary
  // 只收敛后续 spawn admission，再开放 broker tuple；
  // 绝不从后台 completion 异步打断首个 session，也绝不让 spawn 等 10s。
  //
  // fail-closed 理由：CLI 全局配置里存在 tcode-cua 时，返回空 env 会让 agent 按原始
  // 无 broker 凭据启动 MCP 子进程会绕过已获授权的 Helper broker，让 Python
  // MCP 成为实际 TCC 执行主体。broker 未就绪时必须返回 BROKER_UNAVAILABLE，绝不返回空 env。
  try {
    if (host.running && host.checkHealth) {
      // start() intentionally returns an existing handle without probing. Never spawn a new agent
      // with a dead Helper's stale tuple; the session resolver owns on-demand Helper restart,
      // while this lower-level spawn path fails closed until that recovery completes.
      await host.checkHealth(1000);
      // A successful resolver rotation may have recovered the same host while an earlier spawn
      // failure left a retry marker. Healthy live credentials always supersede stale backoff.
      cuaProductHelperAgentEnvRetryAt.delete(host);
      if (hasCuaProductHelperAgentEnvUnavailable(host)) {
        return {
          [BROKER_UNAVAILABLE_ENV]:
            "broker_unavailable: recovered Helper credentials are waiting for a future spawn",
        };
      }
    } else if (retryAt && Date.now() < retryAt) {
      return {
        [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: helper startup retry is deferred",
      };
    }
    const startup = host.start();
    trackCuaProductHelperStartup(host, startup);
    if (host.waitForTransport) {
      // Windows named pipes cannot reserve/rename a final socket. The Helper sends
      // transport_ready once the pipe is bound; use that tuple while full health
      // (native/UIA initialization) continues in the shared startup promise.
      const transport = await waitForCuaHelperStartup(
        host.waitForTransport(CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS),
        CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS,
      );
      if (hasCuaProductHelperAgentEnvUnavailable(host)) {
        return {
          [BROKER_UNAVAILABLE_ENV]:
            "broker_unavailable: recovered Helper credentials are waiting for a future spawn",
        };
      }
      cuaProductHelperTransportSpawns.add(host);
      cuaProductHelperAgentEnvRetryAt.delete(host);
      return {
        [BROKER_SOCKET_ENV]: transport.socketPath,
        [TCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: transport.pluginAuthority,
      };
    }
    // 原来只在 1s 超时后读取预留 tuple，Host 已安全占住 socket 时也会白等。
    // 复用原准入条件提前返回；完整 startup 的失败仍由上面的 tracker 收敛。
    const reserved = host.reservedTransport;
    if (reserved && !hasCuaProductHelperAgentEnvUnavailable(host)) {
      cuaProductHelperReservedSpawns.add(host);
      cuaProductHelperAgentEnvRetryAt.delete(host);
      // 这条 reserved 分支不再下发 BROKER_TOKEN_ENV：broker
      // token 鉴权已整体删除（连接门是代码签名身份）。凭据只剩 socket + authority。
      return {
        [BROKER_SOCKET_ENV]: reserved.socketPath,
        [TCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: reserved.pluginAuthority,
      };
    }
    // 有界 deadline race：cold launch 没在 1s 内 ready 且无预留才 fail-closed。waitForCuaHelperStartup
    // 超时抛 caller_timeout（被下面 catch 当作"后台仍在跑"，不额外设 retryAt）。
    const handle = await waitForCuaHelperStartup(
      startup,
      CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS,
    );
    // Another concurrent spawn may have timed out while this caller was waiting on the shared
    // startup. Never expose the recovered tuple while the resolver still has a pending admission marker.
    if (hasCuaProductHelperAgentEnvUnavailable(host)) {
      return {
        [BROKER_UNAVAILABLE_ENV]:
          "broker_unavailable: recovered Helper credentials are waiting for a future spawn",
      };
    }
    cuaProductHelperAgentEnvRetryAt.delete(host);
    return {
      [BROKER_SOCKET_ENV]: handle.socketPath,
      [TCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: handle.pluginAuthority,
    };
  } catch (error) {
    // caller_timeout 仅表示共享的 30s startup 仍在后台运行；trackCuaProductHelperStartup 会在其
    // 真正失败时建立 backoff。这里提前退避会让已经 ready 的 Helper 仍被后续 Agent 错误禁用。
    const isCallerTimeout = isCuaHelperError(error) && error.code === "caller_timeout";
    if (isCallerTimeout) {
      // 冷启动 rendezvous：Helper 还在起，但 host 已经占住 final socket 并预留了 tuple。
      // 此时下发的凭据是**可用**的——final 上是 host 占位，未验签的 Helper 绑在 .pending
      // 上够不到它；client 连上占位会被立刻 destroy 并按 broker_unavailable 退避重试，
      // Helper 验证通过后 host 原子 rename 让渡，重试自然落到真 Helper 上。
      //
      // 这条分支存在的意义：Helper 未 ready 时只拒绝本次 Agent 的 CUA MCP admission；
      // Helper ready 后仍只影响后续 Agent spawn，不能通过 lifecycle 操作连带冲掉已有会话。
      const reserved = host.reservedTransport;
      if (reserved && !hasCuaProductHelperAgentEnvUnavailable(host)) {
        // 上面的 unavailable marker 检查优先：未完成 admission 收敛时不放出 tuple。
        cuaProductHelperReservedSpawns.add(host);
        cuaProductHelperAgentEnvRetryAt.delete(host);
        return {
          [BROKER_SOCKET_ENV]: reserved.socketPath,
          [TCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: reserved.pluginAuthority,
        };
      }
    }
    markCuaProductHelperAgentEnvUnavailable(host);
    if (!isCallerTimeout) {
      cuaProductHelperAgentEnvRetryAt.set(host, Date.now() + CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS);
    }
    logger.warn(
      undefined,
      `Computer Use Helper broker_unavailable; disabling workspace tcode-cua MCP server for this agent spawn (${cuaHelperStartErrorDetail(error)})`,
    );
    return {
      [BROKER_UNAVAILABLE_ENV]: isCallerTimeout
        ? // 冷启动仍在后台跑——"warming up"，reconcileRecoveredHelper 会在 helper ready 后
          // 只清理后续 spawn marker。
          "broker_unavailable: helper broker warming up"
        : `broker_unavailable: ${cuaHelperStartErrorDetail(error)}`,
    };
  }
}

function cuaHelperStartErrorDetail(error: unknown): string {
  return isCuaHelperError(error)
    ? `${error.code}: ${error.message}`
    : error instanceof Error
      ? error.message
      : String(error);
}

/**
 * 创建包含所有本地服务的 ServiceCollection
 *
 * @param options.parentPort - Electron host process 的 parentPort，
 *        用于 BroadcastService 跨窗口中转。传 null 则广播为空操作。
 */
export function createLocalServices(options: {
  /** Desktop 注入 Main 的私有加解密桥；系统主密钥不进入 Host/CLI。 */
  credentialCipherProvider?: CredentialCipher;
  parentPort?: Parameters<typeof createBroadcastService>[0];
  /** Host 装配层注入的设置权威；与网络 transport 必须来自同一 Window Host 生命周期。 */
  settingService?: ISettingService;
  /** 与注入的本地 Setting 共用写队列；外部远端 Setting 不传，由其权威 Host 完成迁移。 */
  prepareLegacyAccountConnections?: ReturnType<
    typeof createSettingServiceWithMigrations
  >["prepareLegacyAccountConnections"];
  /** 注入后由 ServiceCollection 接管释放，并供 Host 其它 app-managed 下载复用。 */
  hostApiNetworkTransport?: HostApiNetworkTransport;
  /** Desktop Host 请求 Main 登记 Agent 已授权的精确本地视频路径。 */
  authorizeLocalMediaPreviewPath?: (path: string) => Promise<string>;
  /**
   * 插件管理变更成功返回（Window Host 侧信号），桌面 Host 用它重推扩展进程的插件清单，
   * 配置与重置还通知该插件的扩展设置订阅者（docs/plugins/extension-host.md §16.7）。
   */
  onPluginManagementMutated?: (
    event: import("./plugins/pluginManagementService.js").PluginMutationSucceededEvent,
  ) => void;
  processLifecycleReporter?: RuntimeProcessLifecycleReporter;
  taskRuntimeReporter?: RuntimeTaskReporter;
  /** 阻止退出的事项变化（docs/git/worktree.md §6.4）；桌面 Host 转发给 main 汇总确认。 */
  quitBlockerReporter?: {
    onQuitBlockersChanged(blockers: import("@tcode/shared").HostQuitBlocker[]): void;
  };
  /** 正在进行的受管 worktree 操作清单变化；桌面 Host 与远端 Core 按类型汇总。 */
  worktreeActivityReporter?: {
    onDidChangeWorktreeActivities(
      activities: readonly import("@tcode/shared").ManagedWorktreeActivity[],
    ): void;
  };
  /** workspace 文件搜索默认使用内置过滤器；后续规则来源只需在 Host 装配时注入最终实现。 */
  workspaceFileSearchFilter?: WorkspaceFileSearchFilter;
  forwardSessionMessageSendRequested?: (
    request: SessionMessageSendRequested,
  ) => Promise<void> | void;
  /** desktop local host 在 manual run 落库后直接派发，不经过 scheduler 正常路径。 */
  onAutomationManualRunRequested?: (params: {
    automation: TCodeAutomation;
    run: TCodeAutomationRun;
  }) => Promise<void>;
  // 注入点：默认 resolver 已能覆盖 dev/桌面/SSH 远端三类形态；
  // 测试或特殊宿主想强制走自定义 binary/参数时从这里注入。
  tcodeAgentCommandResolver?: TCodeAgentCommandResolver;
  /** Desktop Main 提前异步采集的本机 runtime 环境；Local Host 注入后不再同步启动 login shell。 */
  runtimeProcessEnvPatch?: Record<string, string>;
  /** 本地桌面上次 workspace 缺失时，仅用于 Agent 子进程 spawn.cwd 兜底。 */
  tcodeAgentSpawnFallbackCwd?: string;
  /** desktop-attached remote server 从 Desktop Host 收到的一次性 Agent 网络配置。 */
  remoteAgentNetwork?: {
    httpProxy?: string;
    noProxy?: string;
  };
  /** 所属 Environment 的 TCode Built-in Provider Config 物理路径。 */
  tcodeBuiltinProviderConfigFilePath: string;
  /** HTTP Server 只有在调用方明确配置认证时才暴露跨 Environment Provisioning target。 */
  providerProvisioningTargetEnabled?: boolean;
  /** Desktop Host 私有通知；只在 Source 成功持久化后请求 Main 调度远端镜像。 */
  onProviderProvisioningSourceChanged?: (
    trigger: Exclude<ProviderProvisioningTrigger, "environment-online" | "user-retry">,
  ) => void;
  serviceAuthorityMode?: ServiceAuthorityMode;
  cuaProductMcpServerResolver?: CuaProductMcpServerResolver;
  /** 仅独立服务端装配控制所有者；Desktop Local Host 复用 Main 的收件箱端口。 */
  hubControlOwner?: boolean;
  hubMessageInboxPort?: IHubMessagesService;
  agentRuntimeContext?: {
    getDeviceMid?: () => string | undefined;
    runtimeSurface?: "desktop_local_host" | "remote_workspace_host";
  };
  /** browser-use 执行桥（host→main WebContentsView+CDP）；desktop host 注入，缺省则 browser 不可用。 */
  browserControlExecutor?: BrowserAmbientContextExecutor;
  /** Windows desktop-local Host 的 CUA turn 状态投影；其它 authority 会在装配层拒绝。 */
  cuaOperationStateReporter?: CuaOperationStateReporter;
  /** Desktop Host 请求 Main 登记已校验的插件 UI HTML，换取沙箱句柄。 */
  registerPluginSandbox?: (input: PluginSandboxRegisterInput) => Promise<PluginSandboxHandle>;
  projectStorageHostId?: string;
  /** 只取已在线来源的原始项目快照，不触发 identity 迁移、连接或 Agent 启动。 */
  resolveAppControlDiscoverySource?: (hostId: string) => Promise<AppControlDiscoveryConnection>;
  /** 窄 App 导航端口，由实际窗口/手机导航 owner 注入；缺席返回 unavailable。 */
  appControlNavigation?: AppControlNavigationPort;
  /**
   * 把本 Host 的 AppControlService 交给进程内的可信组件（扩展网关的会话能力，
   * docs/plugins/extension-host.md §17.2）。它不注册进 ServiceCollection，也不在任何 RPC 频道上。
   */
  onAppControlServiceCreated?: (handle: AppControlServiceHandle) => void;
  /** 仅本地 Host 注入界面语言；远端 Host 保持远端自身 Intl。 */
  resolveClientLanguage?: () => string | undefined;
  /** 仅 Desktop Host 注入回复语言；远端与 Web 不注入，CLI 读到 null 后按对话语言回复。 */
  resolveReplyLanguage?: () => string | null;
  /**
   * 动态工作流用户选择变化后的远程转发口。仅桌面 Local Host 注入，
   * desktop-attached remote Host 不注入，避免把收到的模式再次转发。
   */
  forwardDynamicWorkflowUserMode?: (mode: DynamicWorkflowMode | undefined) => void | Promise<void>;
}): ServiceCollection {
  const isDesktopAttachedRemote = options?.serviceAuthorityMode === "desktop-attached-remote";
  // host / remote server 以前直接沿用当前进程环境启动后续服务。
  // GUI 启动的 desktop、SSH/WSL/Docker 拉起的 remote server 往往拿不到用户 login shell 里的 PATH，
  // 导致 bun 这类只在 shell profile 里追加的命令在 TCode Agent/终端里不可见。
  // 这里在所有本地服务启动前统一修正运行时环境，并顺带把内置 rg 注入 PATH，
  // 让 TCode Agent、终端、认证 runtime 共用同一套命令解析结果。
  initializeRuntimeProcessEnv(options?.runtimeProcessEnvPatch);

  const desktopContextPromptEnabledRaw =
    process.env[TCODE_DESKTOP_CONTEXT_PROMPT_ENABLED_ENV]?.trim();
  const desktopContextPromptEnabled =
    desktopContextPromptEnabledRaw === "1"
      ? true
      : desktopContextPromptEnabledRaw === "0"
        ? false
        : undefined;

  // app 自签 CA：首次启动生成一份根 CA（幂等），供 agent 子进程经 NODE_EXTRA_CA_CERTS 信任、
  // 出口代理用其私钥重签。生成失败不应阻断启动（例如只读文件系统），仅记录日志后继续。
  try {
    ensureAppCaCert();
  } catch (error) {
    console.error(formatLogPrefix("appCaCert", process.pid), "ensure app CA cert failed:", error);
  }

  const localSettings = options?.settingService ? null : createSettingServiceWithMigrations();
  const settingService = createObservableSettingService(
    options?.settingService ?? localSettings!.service,
  );
  const resolveCurrentTCodeEndpointOrigin = async () =>
    resolveRuntimeTCodeEndpointOrigin(process.env, {
      overrideOrigin: (await settingService.get()).tcodeEndpointOrigin,
    });
  const credentialCipherProvider =
    options.credentialCipherProvider ??
    createSystemCredentialCipher({ filePath: getCredentialsFilePath() });
  const credentialService = createCredentialService({
    cipherProvider: credentialCipherProvider,
  });
  const broadcastService = createBroadcastService(options?.parentPort ?? null);
  const gitCheckpointService = createGitCheckpointService();
  const hostApiNetworkTransport =
    options?.hostApiNetworkTransport ??
    createHostApiNetworkTransport(async () => {
      const settings = await settingService.get();
      return {
        httpProxy: settings.httpProxy,
        noProxy: settings.httpProxyNoProxy,
        caCertPath: settings.httpProxyCaCertPath,
      };
    });
  const apiClient = createNodeApiClient({
    fetchImpl: hostApiNetworkTransport.fetch,
    resolveTCodeEndpointOrigin: resolveCurrentTCodeEndpointOrigin,
  });
  const systemService = createSystemService();
  // 官方账号登录已下线；onboarding 不再从 oauth 残留补 userId。
  const onboardingRecordService = createOnboardingRecordService({
    loadUserId: async () => null,
    loadHasStoredOccupation: async () => {
      const settings = await settingService.get();
      return Boolean(settings.onboardingOccupation);
    },
  });
  const providerConfigLog = createServiceLogger("provider-config");
  const providerConfigRuntime = createProviderConfigRuntime({
    tcodeBuiltinFilePath: options.tcodeBuiltinProviderConfigFilePath,
    hubManagedResolveEndpointOrigin: resolveCurrentTCodeEndpointOrigin,
    onPersonalConfigRecovery: (event) => {
      providerConfigLog.warn(
        undefined,
        "Personal Provider Config 加载失败，已保留磁盘状态并以内存空配置降级",
        {
          error: event.error,
        },
      );
    },
    onPersonalConfigPollingError: (error) => {
      // 轮询错误只在进入失败状态时回调一次；下一轮仍会自行重试，避免持续故障刷盘。
      providerConfigLog.warn(undefined, "Personal Provider Config 轮询暂时失败，将继续重试", {
        error,
      });
    },
    // 已发布 config.json 保存的是 TCode 用户配置；清理第三方 ACP 不能移除这条升级路径。
    // Repository 仅在新 Personal 配置不存在时导入，并保留旧文件以便回滚。
    readLegacyProviders: () => readLegacyTCodeConfigProviders(),
  });
  const modelSelectionConfiguredDefaultSource = new NodeModelSelectionConfigRepository({
    personalRepository: providerConfigRuntime.personalRepository,
  });
  const providerProvisioningSource = createProviderProvisioningSource({
    cipherProvider: credentialCipherProvider,
    personalRepository: providerConfigRuntime.personalRepository,
    settingService,
    credentialFilePath: getCredentialsFilePath(),
    personalConfigFilePath: join(resolveAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME),
  });
  const providerProvisioningDisposers = [
    () => worktreeProjectChangeEmitter.dispose(),
    providerConfigRuntime.configService.onDidChange((reason) => {
      // 每个 Window Host 都会轮询同一文件；只把本进程成功提交的 updated
      // 作为同步触发，避免其它 Host 的 poll-changed 把一次保存重复计入多个代际。
      if (reason === "personal:updated") {
        options.onProviderProvisioningSourceChanged?.("personal-config");
      }
    }),
  ];
  let providerConnectivityAgentService:
    | Pick<ITCodeAgentService, "testModelConnectivity">
    | undefined;
  const providerRuntime = createProviderRuntimeFromConfigRuntime({
    configRuntime: providerConfigRuntime,
    modelSelectionConfiguredDefaultSource,
    disposeModelSelectionConfiguredDefaultSource: () =>
      modelSelectionConfiguredDefaultSource.dispose(),
    testConnectivity: createProviderSettingsConnectivityTester({
      testModelConnectivity: async (input) => {
        if (!providerConnectivityAgentService) {
          throw new Error("Agent Service 尚未完成模型连通性测试装配");
        }
        return providerConnectivityAgentService.testModelConnectivity(input);
      },
    }),
  });
  // mcpSync/hooks 里引用 tcodeAgentService 的闭包是惰性调用，声明顺序不影响初始化。
  const skillsService = createSkillsService({ isDesktopRuntime: true });
  const mcpSyncService = createMcpSyncService({
    setWorkspaceMcpTrust: (params) => tcodeAgentService.setWorkspaceMcpTrust(params),
    // mcp/list 的 host 消费点收拢到 mcpSync 服务；真实状态检查仍在 agent 进程。
    listMcpServerStatuses: (params) => tcodeAgentService.listMcpServerStatuses(params),
  });
  const pluginSyncService = createPluginSyncService();
  const outputStyleService = createOutputStyleService({ settingService });
  const subagentsService = createSubagentsService({
    isDesktopRuntime: true,
  });
  // 只要当前进程已经装配 Provider Runtime，就由该 Environment 自己的 Selection View
  // 决定执行就绪状态。Desktop-attached remote 也读取远端自己的 Config/Account Facts。
  const modelSelectionReadinessSource = providerRuntime.modelSelection;
  // ===== Computer Use Helper lifecycle 层（port 自 feat）=====
  // 根因修复：app 启动时预 spawn 的 agent 早于 broker ready → buildCuaProductHelperAgentEnv 在
  // 1s grace 内拿不到 ready helper → 返回 BROKER_UNAVAILABLE → 那些 agent 的 computer-use MCP
  // server fail-closed。之后开对话复用这些 Agent 时，Helper lifecycle 不得触发 Agent 重建。
  // 约束：① 有界 spawn grace（1s 后 fail-closed，不等待完整 health budget）；② lifecycle coordinator 懒获取 +
  // 代际 fence（dispose 仅来自显式 workspace 生命周期）；③ 不创建定时健康探测，checkHealth 只在
  // CUA spawn/resolve 等按需边界执行；④ Helper restart 尽可能复用 host transport，既有 Agent
  // 的 session、进程与 MCP stream 保持不变。
  // createDefaultCuaProductHelper() 在 tcodeAgentService 存在之前就要组装 resolver，
  // 但"是否有活跃 turn"这个信号只有 tcodeAgentService 建好之后才能查询。用前向引用占位——resolver 真正
  // 调用 hasActiveTurn() 发生在后续某次 resolveMcpServers（异步），那时 hasActiveTurnRef 早已被赋值。
  // 先用前向引用连接 agent service 的 CUA turn tracker，避免在活跃 CUA 请求中途重启 Helper；
  // service 创建完成后再赋值。Helper recovery 始终不能回收 Agent。
  let hasActiveTurnRef: (() => boolean) | undefined;
  let computerUsePluginServiceRef: Pick<IPluginManagementService, "listPlugins"> | undefined;
  // Agent 的私有快照跨越启停及更新；窗口内 transport 不随原生进程或包目录更换。
  const windowsCuaTransport =
    process.platform === "win32" &&
    options?.serviceAuthorityMode === "desktop-local" &&
    !options?.cuaProductMcpServerResolver
      ? { socketPath: mintBrokerSocketPath(), pluginAuthority: randomBytes(16).toString("hex") }
      : undefined;
  let cuaPackageAdmission: Promise<void> | undefined;
  let releaseCuaPackageAdmission: (() => void) | undefined;
  // 有效运行时只有这一条解析：helper 装配与设置页状态查询（cuaPermissionService.getRuntimeStatus）
  // 共用，同一安装得到同一结论。读取插件列表失败不是校验失败，由调用方处理。
  const evaluateWindowsComputerUseForContext = async (
    context?: CuaProductMcpServerResolverContext,
  ): Promise<ComputerUseRuntimeEvaluation> => {
    if (
      options?.serviceAuthorityMode !== "desktop-local" ||
      !context?.workspacePath ||
      !computerUsePluginServiceRef
    )
      return { state: "inactive" };
    return await evaluateEffectiveComputerUseRuntime({
      pluginService: computerUsePluginServiceRef,
      context: {
        workspacePath: context.workspacePath,
        ...(context.workspaceIdentity ? { workspaceIdentity: context.workspaceIdentity } : {}),
        ...(typeof context.remoteSessionId === "string"
          ? { remoteSessionId: context.remoteSessionId }
          : {}),
      },
    });
  };
  const resolveWindowsComputerUseForContext = async (
    context?: CuaProductMcpServerResolverContext,
  ): Promise<ComputerUsePluginRuntimeDescriptor | undefined> => {
    try {
      const evaluation = await evaluateWindowsComputerUseForContext(context);
      if (evaluation.state === "ready") return evaluation.descriptor;
      if (evaluation.state === "unavailable") {
        // 本次不装配 helper；原因码与版本事实便于定位，与设置页展示的原因同源。
        createServiceLogger("cua-product-helper").warn(
          undefined,
          "Computer Use 插件运行时校验失败",
          {
            code: evaluation.failure.code,
            message: evaluation.failure.message,
            ...(evaluation.failure.details ? { details: evaluation.failure.details } : {}),
          },
        );
      }
      return undefined;
    } catch (error) {
      createServiceLogger("cua-product-helper").warn(undefined, "Computer Use 插件运行时校验失败", {
        message: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  };
  const isCuaEnabledForContext = (context?: CuaProductMcpServerResolverContext): boolean =>
    // 保留 main 原有 gate 行为（避免回归）：dev/internal 特性开启时（TCODE_CUA_DEV_MODE=1 或
    // TCODE_CUA_PRODUCT_HELPER=1）即视为启用，不依赖 config.json 显式 enable——main 的 bootstrap
    // 用 isTCodeCuaInternalFeatureEnabled 门控 bundled plugin，与 feat 的 workspace enablement 不同。
    // 生产路径（dev mode off）回落到官方插件 workspace enablement 判定（与 feat 一致）。
    process.platform !== "win32" &&
    (isTCodeCuaInternalFeatureEnabled(process.env) ||
      isOfficialCuaPluginEnabledForWorkspace({
        env: process.env,
        workingDirectory: context?.workspacePath,
      }));
  const defaultCuaProductHelperLifecycle =
    new CuaHelperLifecycleManager<ManagedDefaultCuaProductHelper>(async (managed) => {
      await managed.helper.host.stop();
    });
  const createManagedDefaultCuaProductHelper = (
    context?: CuaProductMcpServerResolverContext,
    runtime?: ComputerUsePluginRuntimeDescriptor,
  ): ManagedDefaultCuaProductHelper | undefined => {
    let helper: DefaultCuaProductHelper | undefined;
    helper = createDefaultCuaProductHelper({
      // 转发活跃-turn 查询（前向引用，tcodeAgentService 建好后赋值）。
      hasActiveTurn: () => hasActiveTurnRef?.() ?? false,
      pluginRoot: runtime?.pluginRoot,
      windowsTransport: windowsCuaTransport,
      onWindowsUnexpectedExit: () => {
        // 异常退出是恢复边界；显式 stop 不触发此回调，旧实例也不能恢复新版本。
        if (!helper || !isDefaultCuaProductHelperCurrent(helper)) return;
        void helper.resolver.resolveMcpServers(undefined, context).catch((error: unknown) => {
          createServiceLogger("cua-product-helper").warn(
            undefined,
            "Computer Use helper 恢复失败",
            {
              message: error instanceof Error ? error.message : String(error),
            },
          );
        });
      },
    });
    if (!helper) return undefined;

    // 历史默认装配启动 10 秒周期 watchdog；空闲期一次 broker_info 超时就会在后台
    // 调用 resolver.restart()。Helper 不是 Agent runtime owner，且无需在没有 CUA 需求时自愈；
    // 健康检查保留在 spawn env / resolver request boundary，避免后台 timer 干扰其他模块。
    return {
      helper,
      ...(runtime ? { runtimeFingerprint: runtime.fingerprint } : {}),
      ...(context ? { seedContext: context } : {}),
    };
  };
  const getOrCreateDefaultCuaProductHelper = async (
    context?: CuaProductMcpServerResolverContext,
    resolvedRuntime?: ComputerUsePluginRuntimeDescriptor,
  ): Promise<DefaultCuaProductHelper | undefined> => {
    const runtime =
      process.platform === "win32"
        ? (resolvedRuntime ?? (await resolveWindowsComputerUseForContext(context)))
        : undefined;
    // Windows 插件版本在安全边界切换；当前调用持有旧版本，活跃轮次期间保留其 helper。
    if (process.platform === "win32")
      await defaultCuaProductHelperLifecycle.reconcile(
        (current) =>
          hasActiveTurnRef?.() === true ||
          Boolean(runtime && current.runtimeFingerprint === runtime.fingerprint),
      );
    const managed = await defaultCuaProductHelperLifecycle.acquire({
      isAdmitted: () =>
        shouldCreateDefaultCuaProductHelper({
          serviceAuthorityMode: options?.serviceAuthorityMode,
          hasRemoteWorkspaceIdentity:
            Boolean(
              context?.workspaceIdentity && isRemoteWorkspaceIdentity(context.workspaceIdentity),
            ) || Boolean(context?.remoteSessionId),
          hasInjectedResolver: Boolean(options?.cuaProductMcpServerResolver),
          hasBuiltInCuaPlugin:
            process.platform === "win32" ? Boolean(runtime) : isCuaEnabledForContext(context),
        }),
      shouldRetainCurrent: () =>
        process.platform === "win32"
          ? hasActiveTurnRef?.() === true
          : shouldRetainDefaultCuaProductHelper(),
      create: () => createManagedDefaultCuaProductHelper(context, runtime),
    });
    return managed?.helper;
  };
  const isDefaultCuaProductHelperCurrent = (helper: DefaultCuaProductHelper): boolean =>
    defaultCuaProductHelperLifecycle.peek()?.helper === helper;
  // Helper 懒启动：宿主启动时仅探测稳定 socket 上是否有一个
  // 自启动（SDK 首调拉起）的 Helper。只 ping，绝不拉起；300ms 预算。probe 结果仅用于
  // 状态展示 / PiP 凭据发现；权限详情与 onboarding 仍走显式 host 流。
  const probeStableCuaHelperSocket = async (): Promise<string | null> => {
    const socketPath = resolveBrokerSocketPath();
    try {
      const { createConnection } = await import("node:net");
      return await new Promise<string | null>((resolve) => {
        const socket = createConnection(socketPath);
        const finish = (value: string | null): void => {
          socket.destroy();
          resolve(value);
        };
        const timer = setTimeout(() => finish(null), 300);
        socket.on("connect", () => {
          clearTimeout(timer);
          socket.write(`{"id":0,"method":"ping","params":{}}\n`);
          let buffer = "";
          socket.on("data", (chunk: Buffer) => {
            buffer += chunk.toString("utf8");
            if (buffer.includes("\n")) {
              try {
                const nl = buffer.indexOf("\n");
                const reply = JSON.parse(buffer.slice(0, nl)) as { ok?: boolean };
                finish(reply.ok === true ? socketPath : null);
              } catch {
                finish(null);
              }
            }
          });
        });
        socket.on("error", () => {
          clearTimeout(timer);
          finish(null);
        });
      });
    } catch {
      return null;
    }
  };

  // 按需启动：拉起 standalone Helper（稳定 socket）。dev 场景（本 Helper 构建内嵌 dev
  // policy）成对带 unsigned-launcher/external-escape argv，让 ad-hoc 签名的本进程也能过
  // 签名门查询；产品 Helper 不嵌 dev policy，这对 argv 无效（产品签名天然过 Team 门）。
  // 拉起后轮询 ping（5s/100ms），就绪返回 socket 路径，否则 null。
  //
  // dev 判定直接用上游的 isCuaLocalDevelopmentRuntime（@tcode/tcode-cua/broker/server，
  // 即本文件已经用来 import buildHelperOpenArgs 的那个 subpath，可正常导入）。
  //
  // 行为等价性（别误读成安全加固）：上游是 `COMPILED_LOCAL_DEVELOPMENT_RUNTIME &&
  // TCODE_RUNTIME_ENV!=="production"`，而那个编译期常量只有 scripts/build-cua-helper-app.mjs
  // 会用 define 折叠（Helper bundle）；desktop host bundle 没有该 define，于是回退成
  // `process.env.NODE_ENV !== "production"` —— 正是复制品写的那一项。所以在**当前**打包形态下
  // 两者逐字等价，关门靠的是 TCODE_RUNTIME_ENV=production（打包态显式注入且不传 NODE_ENV）。
  //
  // 换成上游的收益是消除漂移面：折叠点、因子个数与 fail-closed 方向都由上游一处决定，
  // 哪天 host bundle 也补上 __TCODE_LOCAL_DEVELOPMENT_RUNTIME__ define（Helper 侧已经有），
  // 编译期门自动生效，不需要再回来改这里。

  const launchStandaloneCuaHelperForStatus = async (): Promise<string | null> => {
    if (process.platform !== "darwin") return null;
    const { existsSync } = await import("node:fs");
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const socketPath = resolveBrokerSocketPath();
    // standaloneHelperCandidatePaths 未在上游 exports 白名单——此处按同一规则枚举安装候选
    //（dev-desktop → dev/ 前缀；app 名一律取 helperConstants，不写字面量）。
    const home = process.env.TCODE_HOME?.trim() || join(homedir(), ".tcode");
    const baseRoot = join(home, "computer-use");
    // 安装布局见上游 helperLauncher.resolveCuaHelperInstallRoot：dev 是独立子根 `dev/` 且 app
    // 名换成 DEV_HELPER_APP_NAME；preview 是独立子根 `preview/` 但**沿用**稳定 app 名
    //（分根的理由是 build id 不同、共享根会互相覆盖安装，不是改名）。
    // 只枚举 HELPER_APP_NAME 导致 dev 下永远找不到候选，设置页拉起静默失败、
    // 权限显示未知。dev 的两种名字都留着：一键 dev bundle 也可能装成稳定名。
    const candidates = [
      join(baseRoot, "dev", DEV_HELPER_APP_NAME),
      join(baseRoot, "dev", HELPER_APP_NAME),
      join(baseRoot, HELPER_APP_NAME),
      join(baseRoot, "preview", HELPER_APP_NAME),
    ];
    const appPath = candidates.find((candidate) => existsSync(candidate));
    if (!appPath) return null;
    // Helper 启动参数统一由 buildHelperOpenArgs 构造，避免多处手写导致漏传或漂移。
    // 设置页只读权限探测不承载 PiP，不传 --launcher-pid 和 --pip-mode；
    // exit-log 使用 .settings.exit.log。新增参数应定义在 HelperLaunchSpec 中供调用方共用。
    const args = buildHelperOpenArgs({
      appPath,
      socketPath,
      exitLogPath: `${socketPath}.settings.exit.log`,
      ...(isCuaLocalDevelopmentRuntime(process.env)
        ? { allowUnsignedLauncherLocalDev: true, allowExternalBrokerClientLocalDev: true }
        : {}),
    });
    try {
      await promisify(execFile)("/usr/bin/open", args, { timeout: 5_000 });
    } catch {
      // LaunchServices 已接单也可能超时；继续等 ping。
    }
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const ready = await probeStableCuaHelperSocket();
      if (ready) return ready;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return null;
  };

  // enabled 与 onCuaPipSessionLifecycle 是否挂上，都由 serviceAuthorityMode 单点决定；
  // 提出来命名，避免下面的启动期诊断与真实取值漂移。
  const cuaPipSessionEnabled =
    process.platform === "darwin" && options?.serviceAuthorityMode === "desktop-local";
  const cuaPipSessionService = createCuaPipSessionService({
    enabled: cuaPipSessionEnabled,
    resolveCredentials: async () => {
      const host = defaultCuaProductHelperLifecycle.peek()?.helper.macPermissionHost;
      // PiP 客户端以 role=presentation 声明，资格由 Helper 按对端（TCode 主进程）签名 identifier 裁决。
      if (host?.running && host.socketPath) {
        return {
          socketPath: host.socketPath,
        };
      }
      // 懒启动：无托管 host 时探测稳定 socket 上自启动的 Helper（probe-only，不拉起）。
      const stable = await probeStableCuaHelperSocket();
      return stable ? { socketPath: stable } : undefined;
    },
  });
  // 启动期就把 PiP 投递链的接线状态写出来。dev 实测 PiP 事件一条都没投，而
  // 「enabled=false」与「lifecycle 回调没挂（tracker 整体 undefined、accept 全程 no-op）」
  // 这两种成因在运行期都不产生任何日志，只能靠这行在启动时分辨——重启即可判定，
  // 不必先跑一轮 CUA。scope 沿用 cua-pip-session：已验证该 logger 的 info 会进宿主日志。
  createServiceLogger("cua-pip-session").info(undefined, "[cua-pip-session] wiring resolved", {
    enabled: cuaPipSessionEnabled,
    platform: process.platform,
    serviceAuthorityMode: options?.serviceAuthorityMode ?? null,
    lifecycleWired: options?.serviceAuthorityMode === "desktop-local",
  });
  // Computer Use Helper macOS 权限状态服务：renderer 经 host RPC 查询当前 Helper 的运行态与权限，并在
  // 用户授权后从明确入口精确重启一次 Helper。重启**必须走 resolver.restart()**（不是裸 host.restart），
  // 因为 resolver 优先复用既有 socket/token；裸 host.restart() 可能 fresh 新凭据，使已有 Agent
  // 继续持有旧 transport，无法连接新的 broker。
  const cuaPermissionService: ICuaPermissionService = {
    // 设置页读取 Windows 运行时校验结果：只读，不 acquire、不启动 helper、不改变插件事实。
    // 与 helper 装配共用 evaluateWindowsComputerUseForContext；投影只含状态、原因码与版本事实。
    async getRuntimeStatus(workspacePath: string, workspaceIdentity?: string) {
      const evaluation = await evaluateWindowsComputerUseForContext(
        workspacePath
          ? { workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}) }
          : undefined,
      );
      return toComputerUseRuntimeStatus(evaluation);
    },
    async getStatus(
      workspacePath: string,
      workspaceIdentity?: string,
      queryOptions?: CuaPermissionStatusQueryOptions,
    ): Promise<CuaPermissionStatusResult> {
      if (process.platform !== "darwin") {
        return {
          available: false,
          reason: "CUA permissions are only available on macOS.",
        };
      }
      const context = workspacePath ? { workspacePath, workspaceIdentity } : undefined;
      // 插件关闭只门控后续 Agent；权限页刷新不得进入 acquire，否则会把仍被已有 Agent 使用的 Helper 停掉。
      if (
        !shouldUseCuaPermissionService({
          cuaEnabled: isCuaEnabledForContext(context),
        })
      ) {
        return {
          available: false,
          reason: "TCode Computer Use is not enabled (plugin off or not product mode).",
        };
      }
      // 懒启动：状态查询绝不拉起 Helper。托管 host 在（如刚完成授权流）→ 全量查询；
      // 否则探测稳定 socket 上自启动的 Helper（probe-only）；都没有 → 未运行（首次使用时自动启动）。
      const peeked = defaultCuaProductHelperLifecycle.peek()?.helper;
      const helper = peeked && isDefaultCuaProductHelperCurrent(peeked) ? peeked : undefined;
      const host = helper ? helper.macPermissionHost : undefined;
      if (!host || !host.running) {
        // Helper 按需启动：设置页查询 = 拉起 standalone Helper（稳定 socket、
        // 无 launcher-pid → 300s 无访问自动休眠，不进托管体系）。拉起后经稳定 socket 查真值。
        let stable = await probeStableCuaHelperSocket();
        if (!stable) {
          stable = await launchStandaloneCuaHelperForStatus();
        }
        if (!stable) {
          return {
            available: false,
            reason:
              "TCode Computer Use is not running; it will start automatically on first Computer Use use.",
            idle: true,
          } satisfies { available: false; reason: string; idle: true };
        }
        // standalone Helper 上直接查权限真值（身份模式，无 token）。
        try {
          const { callBrokerMethod } = await import("@tcode/tcode-cua/broker/helperHealth");
          const report = await callBrokerMethod<{
            grant_owner: string;
            owner?: { display_name?: string };
            accessibility: CuaPermissionState;
            accessibility_probe_ok?: boolean;
            screen_recording: CuaPermissionState;
          }>({
            socketPath: stable,
            method: "permission_status",
            timeoutMs: 3000,
          });
          return {
            grantOwner: report.grant_owner,
            grantOwnerDisplayName: report.owner?.display_name ?? report.grant_owner,
            accessibility: report.accessibility,
            accessibilityProbeOk: report.accessibility_probe_ok === true,
            screenRecording: report.screen_recording,
            screenCaptureProbeOk: false,
          };
        } catch {
          return {
            available: false,
            reason: "TCode Computer Use is starting up; retry in a moment.",
            idle: true,
          } satisfies { available: false; reason: string; idle: true };
        }
      }
      try {
        const report = await host.queryPermissionStatus();
        if (!helper || !isDefaultCuaProductHelperCurrent(helper)) {
          return {
            available: false,
            reason: "TCode Computer Use lifecycle is disposed.",
          };
        }
        // Screen Recording 的真值必须来自一个新进程：撤销对已运行的常驻 Helper 不生效，
        // 它会一直报撤销前的 granted。拿不到真值时 fail-open 沿用 report 值。
        const screenRecording = await resolveCuaScreenRecordingState(host, report.screen_recording);
        if (!isDefaultCuaProductHelperCurrent(helper)) {
          return {
            available: false,
            reason: "TCode Computer Use lifecycle is disposed.",
          };
        }
        // 真实 screen-capture 探针：TCC screen_recording === "granted" 只说明系统记录了授权，并不保证
        // WindowServer 已对本进程放行像素（wallpaper-frame / SR-not-live 背离）。只有真的抓到非空像素
        // 才算 screen 端到端可用——UI 的"就绪/自动关闭"据此判定。fail-closed：探测抛错/超时一律 false。
        // 用预检后的 state 做门控：预检已判 denied 时没有必要再花一次抓屏。
        const screenCaptureProbeOk = await runCuaScreenCaptureReadinessProbe(
          host,
          screenRecording,
          queryOptions,
        );
        if (!isDefaultCuaProductHelperCurrent(helper)) {
          return {
            available: false,
            reason: "TCode Computer Use lifecycle is disposed.",
          };
        }
        const reportedOwnerDisplayName =
          typeof report.owner?.display_name === "string" ? report.owner.display_name : undefined;
        return {
          grantOwner: report.grant_owner,
          grantOwnerDisplayName: reportedOwnerDisplayName ?? report.grant_owner,
          accessibility: report.accessibility,
          accessibilityProbeOk:
            report.accessibility_probe?.ok === true &&
            report.accessibility_probe?.classification === "functional",
          screenRecording,
          screenCaptureProbeOk,
        };
      } catch (error) {
        return {
          available: false,
          reason: `Could not read Computer Use Helper permission status: ${
            error instanceof Error ? error.message : String(error)
          }`,
        };
      }
    },
    async restartHelper(
      workspacePath: string,
      workspaceIdentity?: string,
      restartOptions?: CuaPermissionRestartOptions,
    ): Promise<CuaPermissionRestartResult> {
      if (process.platform !== "darwin") {
        return {
          ok: false,
          reason: "CUA permissions are only available on macOS.",
        };
      }
      const context = workspacePath ? { workspacePath, workspaceIdentity } : undefined;
      // 与 getStatus 一致：插件关闭时不触碰现有 Helper，避免设置页动作改变已有 Agent runtime。
      if (
        !shouldUseCuaPermissionService({
          cuaEnabled: isCuaEnabledForContext(context),
        })
      ) {
        return {
          ok: false,
          reason: "TCode Computer Use is not enabled (plugin off or not product mode).",
        };
      }
      // 走 resolver.restart()，让 host 尽可能复用 transport；不得通过 disposeWorkspace
      // 重建正在运行的 Agent。
      const helper = await getOrCreateDefaultCuaProductHelper(context);
      const resolver =
        helper && helper.macPermissionHost && isDefaultCuaProductHelperCurrent(helper)
          ? helper.resolver
          : undefined;
      if (!resolver) {
        return {
          ok: false,
          reason: "TCode Computer Use is not enabled (plugin off or not product mode).",
        };
      }
      try {
        if (restartOptions?.reason === "permission_granted") {
          await resolver.restartAfterPermissionGrant(restartOptions.onboardingSessionId);
        } else {
          await resolver.restart();
        }
        if (!helper || !isDefaultCuaProductHelperCurrent(helper)) {
          return {
            ok: false,
            reason: "TCode Computer Use lifecycle is disposed.",
          };
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          reason: `Failed to restart TCode Computer Use: ${
            error instanceof Error ? error.message : String(error)
          }`,
        };
      }
    },
  };
  let appControlService: AppControlService | undefined;
  // 受管 worktree 的删除租约：worktree 服务取得，Agent 服务与终端服务据此拒绝新操作（§8.3）。
  const worktreeRemovalGate = createWorktreeRemovalGate();
  const worktreeProjectChangeEmitter = new Emitter<void>();
  const tcodeAgentService = createTCodeAgentService({
    credentialCipherProvider,
    runSessionOperation: (target, operation) =>
      worktreeRemovalGate.runSessionOperation(
        target.sessionId,
        async () => {
          // 只有本地任务可能运行在受管 worktree 中；cwd 只经 project-storage 同一行得到（§2.1）。
          // 没有任务行时返回 null（未知），由闸门在删除期间拒绝，不回退为 workspace 目录。
          if (target.workspaceIdentity?.trim()) return target.workspacePath;
          return (await projectStorage.repository()).readTaskCwd({
            workspacePath: target.workspacePath,
            taskId: target.sessionId,
          });
        },
        operation,
      ),
    resolveAppControlService: () => appControlService,
    appControlSourceServerId: options?.projectStorageHostId ?? "local",
    legacyRemoteTaskIdentity: isDesktopAttachedRemote,
    prepareForkCreation: async (target) => {
      (await projectStorage.repository()).reserveCreatedTask({
        task: { ...target, taskId: target.sessionId },
        parentTaskId: target.parentSessionId,
      });
    },
    // 仅组织预留经过此回调；CLI 持久任务事实仍由原同步器落库。
    prepareSessionCreation: async (target) => {
      const repository = await projectStorage.repository();
      const taskId =
        target.sessionId ??
        (target.creationCommand
          ? deriveSessionCreationId(
              resolveWorkspaceKey(target),
              target.creationCommand.clientId,
              target.creationCommand.commandId,
            )
          : `session_${randomUUID()}`);
      const task = {
        workspacePath: target.workspacePath,
        workspaceIdentity: target.workspaceIdentity,
        taskId,
      };
      const existing = repository.resolveSessionDirectories(task);
      // 首发预留是原请求的事实；任务移动或项目删除后，重复接纳仍复用原执行快照。
      if (existing.creationProjectId !== undefined) {
        if (existing.creationProjectId !== target.projectId)
          throw new Error("同一新建请求不能改选所属项目");
        return { sessionId: taskId, additionalDirectories: existing.additionalDirectories };
      }
      if (target.projectId && existing.projectId === target.projectId)
        return { sessionId: taskId, additionalDirectories: existing.additionalDirectories };
      // 首次创建以所属 Host 的当前主目录为准，不能只靠 Renderer 点击时的存在性检查。
      // 已预留的重试复用原配置，项目软删除或后续编辑不能改变同一 command 的结果。
      const prepared = target.projectId
        ? await projectService.prepareSession({ projectId: target.projectId })
        : null;
      if (prepared && prepared.workspacePath !== target.workspacePath)
        throw new Error("项目主目录已变化，请重新进入新任务");
      const reservation = repository.reserveCreatedTask({
        task,
        projectId: target.projectId,
        creationCommand: target.creationCommand,
        additionalDirectories: prepared?.additionalDirectories ?? target.additionalDirectories,
      });
      return {
        sessionId: reservation.taskId,
        additionalDirectories: reservation.additionalDirectories,
      };
    },
    resolveSessionDirectories: async (target) =>
      (await projectStorage.repository()).resolveSessionDirectories({
        ...target,
        taskId: target.sessionId,
      }).additionalDirectories,
    resolveSessionProjectName: async (target) =>
      (await projectStorage.repository()).resolveSessionDirectories({
        ...target,
        taskId: target.sessionId,
      }).projectName ?? null,
    resolveAutomationProject: async (target) => {
      const repository = await projectStorage.repository();
      if (target.targetTaskId) {
        // CronCreate 只能继承真正绑定的父任务；不能让模型提交任意项目 ID。
        const task = await taskIndexRepo.getTaskMeta({ ...target, taskId: target.targetTaskId });
        const directories = repository.resolveSessionDirectories({
          ...target,
          taskId: target.targetTaskId,
        });
        // 首轮工具调用可能早于索引投影落库；同一 Host 的首发预留已经能够证明归属。
        if (!task && directories.creationProjectId === undefined)
          throw new Error("定时任务绑定的原任务不存在");
        return directories.projectId;
      }
      if (!target.projectId) return null;
      const prepared = await projectService.prepareSession({ projectId: target.projectId });
      if (prepared.workspacePath !== target.workspacePath)
        throw new Error("定时任务所属项目主目录已变化，请重新选择项目");
      return target.projectId;
    },
    resolveDynamicWorkflowClientConfig: async () =>
      createDynamicWorkflowClientConfig("onDemand", "default"),
    ...(!isDesktopAttachedRemote
      ? {
          resolveDynamicWorkflowUserMode: async () =>
            normalizeDynamicWorkflowMode((await settingService.get()).dynamicWorkflowMode),
        }
      : {}),
    forwardDynamicWorkflowUserMode: options?.forwardDynamicWorkflowUserMode,
    resolveOutputStyleSnapshot: () => outputStyleService.resolveActiveStyle(),
    ...(modelSelectionReadinessSource ? { modelSelectionReadinessSource } : {}),
    authorizeLocalMediaPreviewPath: options?.authorizeLocalMediaPreviewPath,
    commandResolver: options?.tcodeAgentCommandResolver,
    presentationSurface: resolveTCodeAgentPresentationSurface({
      runtimeSurface: options?.agentRuntimeContext?.runtimeSurface,
      serviceAuthorityMode: options?.serviceAuthorityMode,
      desktopContextPromptEnabled,
    }),
    onAutomationManualRunRequested: options?.onAutomationManualRunRequested,
    // createLocalServices 虽然暴露了 reporter 注入点，旧装配却没有继续传给
    // TCodeAgentProcessManager，导致 host 永远不向 main 上报 Agent spawn/exit，进程监控器
    // 因而看不到实际运行的 Agent，也无法验证只读到可写升级是否复用同一进程。
    processLifecycleReporter: options?.processLifecycleReporter,
    spawnFallbackCwd: options?.tcodeAgentSpawnFallbackCwd,
    waitForSpawnAdmission: async (context) => {
      // 包事务自己使用管理泳道；只等待新主 Agent，避免管理进程等待自己的目录事务。
      if (!context.lane) await cuaPackageAdmission;
    },
    // browser-use：host→main 执行桥透传给 agent service 的 onRequest browserExecute 路由。
    browserControlExecutor: options?.browserControlExecutor,
    // 官方 Server MCP 身份头：host 是唯一身份权威，Agent 经反向请求索取。
    // Provider 存在性读取正式 Model Selection View；不恢复旧 Provider Snapshot。
    officialMcpAuthHeadersResolver: createOfficialMcpAuthHeadersResolver(),
    cuaOperationStateReporter: shouldEnableCuaOperationStateReporter({
      serviceAuthorityMode: options?.serviceAuthorityMode,
      hasReporter: Boolean(options?.cuaOperationStateReporter),
    })
      ? options?.cuaOperationStateReporter
      : undefined,
    // TCode 只发布 turn/session 事实；面板 terminal policy 由 producer coordinator 决定。
    ...(options?.serviceAuthorityMode === "desktop-local"
      ? {
          onCuaPipSessionLifecycle: (workspace, event, metadata) => {
            if (metadata?.isCurrentSource && !metadata.isCurrentSource()) return;
            if (process.platform !== "win32") {
              // 物理Runtime退役只释放Windows代际资源，不是公开PiP会话永久关闭。
              if (event.kind !== "runtime-retired")
                void cuaPipSessionService.publishLifecycle(event);
              return;
            }
            if (
              workspace.workspaceIdentity &&
              isRemoteWorkspaceIdentity(workspace.workspaceIdentity)
            )
              return;
            const parsed = parseWindowsGhostSessionEvent(event);
            const helper = defaultCuaProductHelperLifecycle.peek()?.helper;
            // 同步捕获当前owner；不进入acquire/准入，不因插件关闭遗漏已有光标组的释放。
            if (
              !parsed ||
              !helper ||
              !isDefaultCuaProductHelperCurrent(helper) ||
              !helper.host.publishSessionLifecycle
            )
              return;
            void helper.host
              .publishSessionLifecycle(parsed, metadata)
              .then((result) => {
                if (!result.applied)
                  createServiceLogger("cua-product-helper").debug(
                    undefined,
                    "Windows光标生命周期未应用",
                    { kind: parsed.kind, reason: result.reason },
                  );
              })
              .catch((cause: unknown) => {
                createServiceLogger("cua-product-helper").warn(
                  undefined,
                  "Windows光标生命周期发布失败",
                  {
                    kind: parsed.kind,
                    error: cause instanceof Error ? cause.message : String(cause),
                  },
                );
              });
          },
        }
      : {}),
    // 设置页的 HTTP 代理、No Proxy + 自定义 CA 按 spawn 时读取注入 agent 子进程 env，
    // 覆盖模型 API / MCP / Bash 出口流量并信任用户显式配置的证书；改动后下次启动 agent 生效。
    resolveSpawnEnv: async (context) => {
      const [settings] = await Promise.all([settingService.get(), providerRuntime.start()]);
      // 内置 Subagent 的旧覆盖必须在 CLI 独立读取之前导入，不能等待设置页操作。
      await subagentsService.prepareRuntimeState();
      const agentNetwork =
        isDesktopAttachedRemote && options?.remoteAgentNetwork
          ? options.remoteAgentNetwork
          : {
              httpProxy: settings.httpProxy,
              noProxy: settings.httpProxyNoProxy,
            };
      // 与 helper 创建同一个门控（isCuaEnabledForContext：dev/internal 特性 OR 官方插件 enablement），
      // 避免 dev mode 下 helper 建了但 resolveSpawnEnv 漏注入 broker env 的割裂。
      // 插件管理进程是启用事实的读取端，不能在自己的 spawn 中再次请求 plugins/list。
      const windowsRuntime =
        process.platform === "win32" && context.lane !== "plugin-management"
          ? await resolveWindowsComputerUseForContext(context)
          : undefined;
      const cuaPluginEnabled =
        process.platform === "win32" ? Boolean(windowsRuntime) : isCuaEnabledForContext(context);
      // 懒启动：darwin 上 spawn 绝不 acquire 拉起 Helper——已有 host（peek，比如刚走过
      // 授权流）则复用其 tuple；否则只注入稳定 socket，SDK 首次 CUA 调用自行拉起
      // （宿主启动/spawn 均不使 Helper 常驻）。win32 保留 acquire（token 模式）。
      const peekedHelper = defaultCuaProductHelperLifecycle.peek()?.helper;
      const helper =
        process.platform === "win32" && context.lane !== "plugin-management"
          ? await getOrCreateDefaultCuaProductHelper(context, windowsRuntime)
          : !cuaPluginEnabled
            ? undefined
            : peekedHelper && isDefaultCuaProductHelperCurrent(peekedHelper)
              ? peekedHelper
              : process.platform === "darwin"
                ? undefined
                : await getOrCreateDefaultCuaProductHelper(context);
      // setting.get / 生命周期队列都可能跨过 host dispose。仅凭调用前的 enabled 会让延迟恢复的
      // resolveSpawnEnv 在 terminal fence 后重新启动 Helper；必须在真正构造 env 前校验代际。
      const cuaProductHelperHost =
        helper && isDefaultCuaProductHelperCurrent(helper) ? helper.host : undefined;
      let cuaProductHelperEnv: Record<string, string> = {};
      if (!helper && cuaPluginEnabled && process.platform === "darwin") {
        // 懒启动：无托管 host 时注入稳定 socket；无 token（身份模式）、无 pluginAuthority
        // （其校验方就是 host，host 缺席时无意义）。SDK ensureBrokerAvailable 负责拉起。
        // pluginAuthority 是 agent 进程内的 config-provenance 随机数（bootstrap 捕获后写进
        // node_repl 配置 env，core 比对两者证明该配置出自本 bootstrap 而非用户配置文件）；
        // 它不需要 host——托管态由 host 铸造，懒启动态在此按 spawn 铸造，语义与校验完全一致。
        cuaProductHelperEnv = {
          [BROKER_SOCKET_ENV]: resolveBrokerSocketPath(),
          [TCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: randomBytes(16).toString("hex"),
        };
      } else if (cuaProductHelperHost && helper) {
        const candidateEnv = await buildCuaProductHelperAgentEnv(
          cuaProductHelperHost,
          createServiceLogger("cua-product-helper"),
        );
        // host.start/checkHealth 也会 await；dispose 可能在这段等待中同步落 terminal fence。
        // 返回 spawn env 前二次核对代际，失效时显式标成 unavailable，绝不把已回收 tuple 交给晚到 Agent。
        if (isDefaultCuaProductHelperCurrent(helper)) {
          cuaProductHelperEnv = candidateEnv;
        } else {
          cuaProductHelperEnv = {
            [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: helper lifecycle is disposed",
          };
        }
      } else if (cuaPluginEnabled && defaultCuaProductHelperLifecycle.disposed) {
        cuaProductHelperEnv = {
          [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: helper lifecycle is disposed",
        };
      }
      const telemetryEnv = getCapturedTCodeAgentTelemetryEnv();
      const telemetryConfigured = Boolean(
        telemetryEnv.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || telemetryEnv.OTEL_EXPORTER_OTLP_ENDPOINT,
      );
      const telemetryDeviceMid = telemetryConfigured
        ? options?.agentRuntimeContext?.getDeviceMid?.()?.trim()
        : undefined;
      // Host 是旧配置迁移的唯一写入者。Agent spawn 前等待初始化完成，避免 Worker
      // 先拿到尚不存在的 provider_config.json 并发布短暂空 Registry。
      await providerConfigRuntime.start();
      return {
        ...buildAgentRuntimeEnv({
          httpProxy: agentNetwork.httpProxy,
          noProxy: agentNetwork.noProxy,
          caCertPath: settings.httpProxyCaCertPath,
        }),
        // 把 host 解析出的权威 origin（含 settings 覆盖）下发给 agent，否则 agent 侧只按
        // env 推导，test env + 自定义端点时两侧信任判定的输入分叉、官方 MCP 整体 fail closed。
        ...buildAgentEndpointOriginEnv(await resolveCurrentTCodeEndpointOrigin()),
        // Agent 模型请求的 X-Client-Language 默认取 Agent 进程 Intl，切换界面语言后下一次启动生效。
        ...buildAgentClientLanguageEnv(options?.resolveClientLanguage?.()),
        // broker 凭据（socket/token）注入 agent spawn env，让内置 tcode-cua plugin 的
        // computer-use MCP server 经 __tcode-plugin-host 恢复 token 后连上 broker。
        // 上面 cuaProductHelperEnv 已完成代际校验与 unavailable 兜底，取代 staging 侧
        // 直接调用 buildCuaProductHelperAgentEnv 的旧路径。
        ...cuaProductHelperEnv,
        // 预留值只用于本机 Agent 的私有快照；实际调用先经过任务边界的 helper 健康确认。
        // 插件管理、远端和已关闭窗口不得取得预留值，也不能用旧启动结果复活 helper。
        ...(windowsCuaTransport &&
        context.lane !== "plugin-management" &&
        !defaultCuaProductHelperLifecycle.disposed &&
        !(context.workspaceIdentity && isRemoteWorkspaceIdentity(context.workspaceIdentity))
          ? {
              [BROKER_SOCKET_ENV]: windowsCuaTransport.socketPath,
              [TCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: windowsCuaTransport.pluginAuthority,
              [BROKER_UNAVAILABLE_ENV]: "",
            }
          : {}),
        ...buildAgentTelemetrySpawnEnv({
          deviceMid: telemetryDeviceMid,
          runtimeSurface: options?.agentRuntimeContext?.runtimeSurface ?? "remote_workspace_host",
          telemetryEnv,
          userId: undefined,
        }),
        ...createNodeProviderRuntimePathEnv({
          // Built-in Active 路径按当前 Endpoint 隔离，不能通过同步的固定路径
          // getter 读取；Agent spawn 必须等待本轮 Endpoint Source 完成解析和物化。
          tcodeBuiltinFilePath: await providerConfigRuntime.resolveTCodeBuiltinActiveFilePath(),
          tcodeBuiltinBundledFilePath: options.tcodeBuiltinProviderConfigFilePath,
          personalFilePath: join(resolveAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME),
          hubManagedFilePath: join(resolveAppConfigDir(), HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME),
        }),
      };
    },
    ...(isDesktopAttachedRemote
      ? { sessionRuntimePreferencesAuthority: "external" as const }
      : {
          sessionRuntimePreferencesAuthority: "local" as const,
          resolveSessionRuntimePreferences: async (scope) => {
            // 预算已统一，不能把可选远端配置作为本地/手机 shared-host 建会话的前置条件。
            const settings = await settingService.get();
            const modelContextBudgetStrategy = DEFAULT_TCODE_MODEL_CONTEXT_BUDGET_STRATEGY;
            return {
              askUserQuestionAutoResolutionEnabled:
                settings.askUserQuestionAutoResolutionEnabled !== false,
              nativeSearchEnhancementsEnabled: settings.nativeSearchEnhancementsEnabled !== false,
              toolSearchMode:
                (settings as { toolSearchMode?: "auto" | "local" | "off" }).toolSearchMode ??
                DEFAULT_APP_TOOL_SEARCH_MODE,
              totalTokensReminderEnabled: settings.totalTokensReminderEnabled === true,
              agentAlwaysBackgroundEnabled: settings.agentAlwaysBackgroundEnabled !== false,
              webFetchEnabled: settings.webFetchEnabled === true,
              webFetchPrivateNetworkEnabled: settings.webFetchPrivateNetworkEnabled === true,
              webSearchEnabled: settings.webSearchEnabled === true,
              memoryEnabled: settings.memoryEnabled === true,
              modelContextBudgetStrategy,
              // user-execution 只消费 Shell；共享默认策略是统一 result schema 的兼容占位，
              // 不会覆盖 runtime-materialization 阶段已经固定的 strategy。
              ...(scope === "user-execution" && settings.integratedTerminalShell
                ? { integratedTerminalShell: settings.integratedTerminalShell }
                : {}),
            };
          },
        }),
    // 只有 Desktop Host 注入回复语言；远端与 Web 不注入，CLI 读到 null 后按对话语言回复。
    resolveReplyLanguage: options?.resolveReplyLanguage,
  });

  const pluginUiAccounts = createPluginUiAccountBindings({
    async readAccount() {
      // TCode 不启用官方账号，实例仍按 Agent 的工作区、插件、代际与令牌隔离。
      return null;
    },
    open: (params) => tcodeAgentService.openMcpUiInstance(params),
    close: (params) => tcodeAgentService.closeMcpUiInstance(params),
  });

  const pluginUiBridgeService = createPluginUiBridgeService({
    openInstance: (params) => pluginUiAccounts.open(params),
    closeInstance: (params) => pluginUiAccounts.close(params),
    validateInstance: (params) => tcodeAgentService.validateMcpUiInstance(params),
    recycleInstance: (params) => tcodeAgentService.recycleMcpUiInstance(params),
    // 插件 UI：资源读取与 UI 工具调用都发生在 session 所在的 agent 进程；host 只做校验与登记。
    readMcpResource: (params) => tcodeAgentService.readMcpResource(params),
    callMcpToolForUi: (params) => tcodeAgentService.callMcpToolForUi(params),
    cancelMcpToolCallForUi: (params) => tcodeAgentService.cancelMcpToolCallForUi(params),
    readMcpResourceForUi: (params) => tcodeAgentService.readMcpResourceForUi(params),
    listMcpResourcesForUi: (params) => tcodeAgentService.listMcpResourcesForUi(params),
    listMcpResourceTemplatesForUi: (params) =>
      tcodeAgentService.listMcpResourceTemplatesForUi(params),
    subscribeMcpResourceForUi: (params) => tcodeAgentService.subscribeMcpResourceForUi(params),
    unsubscribeMcpResourceForUi: (params) => tcodeAgentService.unsubscribeMcpResourceForUi(params),
    listPluginUiSurfaces: (params) => tcodeAgentService.listPluginUiSurfaces(params),
    registerSandbox: options?.registerPluginSandbox,
  });

  // App-Provided Tools：页面工具登记与模型调用的认领 / 回传都发生在 session 所在的 agent 进程。
  const pluginUiSamplingService = createPluginUiSamplingService({
    sample: (params) => tcodeAgentService.sampleMcpApp(params),
    cancelSampling: (params) => tcodeAgentService.cancelMcpAppSampling(params),
  });

  const pluginUiAppToolsService = createPluginUiAppToolsService({
    registerAppToolsForUi: (params) => tcodeAgentService.registerAppToolsForUi(params),
    unregisterAppToolsForUi: (params) => tcodeAgentService.unregisterAppToolsForUi(params),
    claimAppToolCallForUi: (params) => tcodeAgentService.claimAppToolCallForUi(params),
    resolveAppToolCallForUi: (params) => tcodeAgentService.resolveAppToolCallForUi(params),
  });

  providerConnectivityAgentService = tcodeAgentService;
  computerUsePluginServiceRef = tcodeAgentService;
  // Helper health probe 短暂超时不应在 Computer Use turn 中途回收 Agent。resolver 会把 restart
  // 推迟到下一个 request/turn 边界；若 broker 确实已失效，当前 turn 会自然失败并由下一次请求恢复。
  hasActiveTurnRef = () => tcodeAgentService.hasActiveCuaOperationTurn();
  // desktop-continuous UI 直接订阅 tcodeSessionService，绕开 TCode task adapter 的
  // mapServiceEvent 路径，导致 task_complete 永远不会写回 sqlite，侧边栏 spinner 不停。
  // 在 services 层装配一个共享的 taskIndexRepo + syncer，session 任意入口都会唤醒
  // shadow 订阅，把 runtime 终态收敛进 sqlite。
  const taskIndexRepo = isDesktopAttachedRemote
    ? projectRemoteTaskIndex(new TaskIndexRepo(undefined, 5000, true))
    : new TaskIndexRepo();
  const projectStorage = createProjectStorage({
    database: taskIndexRepo,
    // 控制端设置不能在远端变成本地目录项目；远端目录仍经所属 attachment 显式选择。
    settings: () =>
      isDesktopAttachedRemote
        ? Promise.resolve({ lastWorkspaceSession: [] })
        : settingService.get(),
    backupDirectory: join(getTCodeDataRootDir(), "backup"),
    remoteSingleRoot: isDesktopAttachedRemote,
    warn: (message) => createServiceLogger("project-storage").warn(undefined, message),
  });
  const tcodeTaskIndexSyncer = createTCodeTaskIndexSyncer({
    agentService: tcodeAgentService,
    taskIndexRepo,
  });
  // The plugin can be toggled at runtime. Do not let a previously created resolver continue
  // health-checking/restarting Helper after disable, and create it lazily after enable.
  // 动态 resolver：isPluginEnabled 与 helper 创建用同一个 isCuaEnabledForContext 门控（dev mode 一致），
  // 避免开发场景下 resolver pass-through 而 helper 已建的割裂。
  const defaultCuaProductMcpServerResolver = createDynamicCuaProductMcpServerResolver({
    failOnStale: process.platform === "win32",
    isPluginEnabled: async (context) =>
      process.platform === "win32"
        ? Boolean(await resolveWindowsComputerUseForContext(context))
        : isCuaEnabledForContext(context),
    getResolver: async (context) => {
      // Windows 在需求边界按插件 owner 的当前版本装配；macOS 保留原有惰性接线。
      const helper =
        process.platform === "win32"
          ? await getOrCreateDefaultCuaProductHelper(context)
          : defaultCuaProductHelperLifecycle.peek()?.helper;
      return helper && isDefaultCuaProductHelperCurrent(helper) ? helper.resolver : undefined;
    },
    isResolverCurrent: (resolver) =>
      defaultCuaProductHelperLifecycle.peek()?.helper.resolver === resolver,
  });
  const cuaProductMcpServerResolver =
    options?.cuaProductMcpServerResolver ?? defaultCuaProductMcpServerResolver;
  const tcodeSessionService = createTCodeSessionService({
    agentService: tcodeAgentService,
    taskIndexSyncer: tcodeTaskIndexSyncer,
    cuaProductMcpServerResolver,
  });
  const gitCommitMessageGenerator = new GitCommitMessageGenerator({
    currentModelProvider: {
      async readCurrentModel() {
        // Git sidecar 属于目标 Environment；初始模型直接读取同一 Host View，
        // 不再通过临时 Agent workspace state 反推模型与 reasoning。
        return (await providerRuntime.modelSelection.getView()).preferredSelection ?? null;
      },
    },
    textGenerator: {
      async generateText(params) {
        return await tcodeAgentService.generateWorkspaceText({
          workspacePath: params.workspacePath,
          ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
          selection: params.selection,
          prompt: params.prompt,
          querySource: params.querySource,
        });
      },
    },
    logger: createServiceLogger("git-commit-message"),
  });
  const gitService = createGitService({
    commitMessageGenerator: gitCommitMessageGenerator,
  });
  // task wrapper 由 TCode task service adapter 提供；核心 session 状态由 TCode agent server 维护。
  const tcodeTaskService = createTCodeTaskServiceAdapter({
    tcodeAgentService,
    taskIndexRepo,
    taskIndexSyncer: tcodeTaskIndexSyncer,
    settingService,
    cuaProductMcpServerResolver,
  });
  const fileService = createFileService({
    workspaceFileSearchFilter: options?.workspaceFileSearchFilter,
  });
  const projectService = createProjectService({
    ...(!isDesktopAttachedRemote
      ? {
          data: {
            repository: projectStorage.dataRepository,
            port: createProjectDataPort({
              agent: {
                measure: (params) => {
                  if (!tcodeAgentService.measureSessionData)
                    throw new Error("project.data-unavailable");
                  return tcodeAgentService.measureSessionData(params);
                },
                purge: (params) => {
                  if (!tcodeAgentService.purgeSessionData)
                    throw new Error("project.data-unavailable");
                  return tcodeAgentService.purgeSessionData(params);
                },
              },
              checkpointDirectory: getWorkspaceCheckpointDirectory,
              withCheckpointLock: withWorkspaceCheckpointLock,
            }),
          },
        }
      : {}),
    repository: projectStorage.repository,
    workspaceDirectory: join(getTCodeDataRootDir(), "workspace"),
    remoteSingleRoot: isDesktopAttachedRemote,
    onDidChangeTasks: (listener) => {
      const taskDisposable = taskIndexRepo.onDidChange(listener);
      const worktreeDisposable = worktreeProjectChangeEmitter.event(listener);
      return {
        dispose() {
          taskDisposable.dispose();
          worktreeDisposable.dispose();
        },
      };
    },
    directories: { home: async () => homedir(), read: (params) => fileService.readdir(params) },
  });
  // 终端实例需要同时注册给 renderer 与供 worktree 删除前的占用检查使用，必须是同一个实例。
  const terminalService = createTerminalService({
    settingService,
    isCwdBlocked: (cwd) => worktreeRemovalGate.isRemoving(cwd),
  });
  const managedWorktrees = createManagedWorktreeServices({
    repository: projectStorage.repository,
    git: createGitWorktreeRepo({
      commandProvider: createGitCommandProvider(),
      dataBaseDir: getDataBaseDir,
    }),
    removalGate: worktreeRemovalGate,
    runtime: {
      hasTerminalsUnder: async (path) =>
        (await terminalService.listTerminalIdsUnderPath({ path })).length > 0,
      releaseSessionsUnder: async (directory) => {
        if (!tcodeAgentService.releaseSessionsUnderDirectory)
          throw new Error("worktree.release-unsupported");
        return await tcodeAgentService.releaseSessionsUnderDirectory({ directory });
      },
      measureDirectory: async (path) => {
        let bytes = 0;
        let lastModifiedAt: number | null = null;
        await walkStorageRoot({
          rootPath: path,
          concurrency: 2,
          onEntry: (entry) => {
            bytes += entry.bytes;
            if (lastModifiedAt === null || entry.mtimeMs > lastModifiedAt)
              lastModifiedAt = entry.mtimeMs;
          },
        });
        return { bytes, lastModifiedAt };
      },
    },
    agent: {
      supportsWorktreeCwd: async (target) =>
        (await tcodeAgentService.supportsWorktreeCwd?.(target)) ?? false,
      // HOST_WORKTREE_COMMAND 只有本服务能设置，渲染进程经 RPC 无法携带（§5.1）。
      sendCommand: (command) =>
        tcodeAgentService.sendConversationCommandV4({ ...command, [HOST_WORKTREE_COMMAND]: true }),
      queryCommandResult: async (target) => {
        if (!tcodeAgentService.queryCommandResult) throw new Error("worktree.query-unsupported");
        return await tcodeAgentService.queryCommandResult(target);
      },
    },
    reportActivity: (activities) => {
      options?.worktreeActivityReporter?.onDidChangeWorktreeActivities(activities);
      if (options?.quitBlockerReporter) {
        const blockers = (["worktree-creating", "worktree-removing"] as const)
          .map((kind) => ({
            kind,
            count: activities.filter((item) => item.kind === kind).length,
          }))
          .filter((blocker) => blocker.count > 0);
        options.quitBlockerReporter.onQuitBlockersChanged(blockers);
      }
    },
    afterChange: async () => {
      worktreeProjectChangeEmitter.fire();
    },
  });
  appControlService = createAppControlService({
    sourceServerId: options?.projectStorageHostId ?? "local",
    projects: projectService,
    discovery: createAppControlDiscoveryDirectory({
      sourceServerId: options?.projectStorageHostId ?? "local",
      projects: projectService,
      resolveSource: options?.resolveAppControlDiscoverySource,
    }),
    tasks: tcodeTaskService,
    agent: tcodeAgentService,
    models: providerRuntime.modelSelection,
    navigation: options?.appControlNavigation,
    prepareCreation: ({ projectId }) => projectService.prepareSession({ projectId }),
    findCreationReceipts: async (creationCommand) =>
      (await projectStorage.repository()).findCreationReceipts({ creationCommand }),
    reserveFork: async (target) => {
      // 分叉正文由 CLI 创建；产品归属仍经 Host 的既有原子预留 owner。
      (await projectStorage.repository()).reserveCreatedTask({
        task: target,
        projectId: target.projectId,
        forkedFromTaskId: target.forkedFromTaskId,
      });
    },
  });
  options?.onAppControlServiceCreated?.({
    service: appControlService,
    sourceServerId: options?.projectStorageHostId ?? "local",
  });
  const mediaPreviewService = createMediaPreviewService({
    fileService,
    authorizeLocalMediaPreviewPath: options?.authorizeLocalMediaPreviewPath,
    createLocalMediaPreviewUrl: buildLocalMediaPreviewUrl,
  });
  const conversationShareClient = new ConversationShareHttpClient({
    // 分享运行时始终走真实 API；测试/Mock 场景应在 service 单测或 Web fixture 中显式注入，
    // 不能让开发环境默认生成仅存在于进程内存的 mock-share 链接。
    apiClient,
    baseUrl: buildRuntimeTCodeApiUrl(process.env, "/api/v1"),
    tokenProvider: createConversationShareDeviceTokenProvider(credentialService),
  });
  const conversationShareService: IConversationShareServiceType = isDesktopAttachedRemote
    ? createUnsupportedConversationShareService({
        message: "Conversation publishing is not available for remote workspaces",
      })
    : new ConversationShareService({
        tcodeAgentService,
        tcodeSessionService,
        client: conversationShareClient,
        artifactSource: createLocalConversationShareArtifactSource(),
      });
  // 注册链上的懒工厂（如 OffPeak）会各自创建 tasks-index sqlite repo；先收集到本数组，
  // services 集合建好后在 return 前统一登记进 sharedSqliteRepos 侧表
  const sqliteReposToClose: Array<{ close(): void }> = [];
  const services = new ServiceCollection()
    .register(IProjectService, projectService)
    .register(IFileService, fileService)
    .register(IMediaPreviewService, mediaPreviewService)
    .register(IGitService, gitService)
    .register(IManagedWorktreeService, managedWorktrees.worktrees)
    .register(IManagedWorktreeInventoryService, managedWorktrees.inventory)
    .register(IGitCheckpointService, gitCheckpointService)
    .register(ISystemService, systemService)
    .register(ITerminalService, terminalService)
    .register(ISettingService, settingService)
    .register(IOnboardingRecordService, onboardingRecordService)
    .register(ICredentialService, credentialService)
    .register(IBroadcastService, broadcastService)
    .register(ITCodeTaskService, tcodeTaskService)
    .register(ITCodeAgentService, tcodeAgentService)
    .register(
      IGenUiService,
      createGenUiService({ registerSandbox: options?.registerPluginSandbox }),
    )
    .register(IPluginUiBridgeService, pluginUiBridgeService)
    .register(IPluginUiSamplingService, pluginUiSamplingService)
    .register(IPluginUiAppToolsService, pluginUiAppToolsService)
    .register(ITCodeSessionService, tcodeSessionService)
    .register(ICuaPermissionService, cuaPermissionService)
    .register(ICuaPipSessionService, cuaPipSessionService)
    .register(IConversationShareService, conversationShareService)
    .register(IFileWatcherService, createFileWatcherService())
    .register(
      IUsageStatsService,
      createUsageStatsService({
        tcodeAgentService,
      }),
    )
    .register(
      IClientConfigService,
      createClientConfigService({
        apiClient,
        cacheRoot: join(resolveAppConfigDir(), "client-config"),
        resolveEndpointOrigin: resolveCurrentTCodeEndpointOrigin,
      }),
    )
    .register(
      IClientScenesService,
      createClientScenesService({
        apiClient,
        cacheRoot: join(resolveAppConfigDir(), "client-scenes"),
        resolveEndpointOrigin: resolveCurrentTCodeEndpointOrigin,
      }),
    )
    .register(ISkillsService, skillsService)
    .register(ISkillSyncService, createSkillSyncService())
    .register(IMcpSyncService, mcpSyncService)
    .register(IUserConfigSyncService, createUserConfigSyncService())
    // 合并 MCP/Plugin Management 服务装配时误删了 plugin-sync 注册，
    // RemoteServiceAccess 仍会请求该频道，导致本地候选枚举超时、远端同步无法开始。
    .register(IPluginSyncService, pluginSyncService)
    .register(IPluginsService, createPluginsService({ isDesktopRuntime: true }))
    // 设置页插件管理薄服务——plugins/* 旧协议词的 host 侧唯一消费点。
    .register(
      IPluginManagementService,
      createPluginManagementService({
        tcodeAgentService,
        onMutationSucceeded: options?.onPluginManagementMutated,
        beforeRuntimeChanged: async (context) => {
          if (
            (context.pluginId && context.pluginId !== "computer-use@tcode-hub") ||
            (context.pluginName && context.pluginName !== "computer-use") ||
            (context.marketplace && context.marketplace !== "tcode-hub")
          )
            return;
          if (!windowsCuaTransport) return;
          if (hasActiveTurnRef?.()) throw new Error("电脑控制任务正在运行，请停止任务后修改插件");
          cuaPackageAdmission ??= new Promise<void>((resolve) => {
            releaseCuaPackageAdmission = resolve;
          });
          // 截图库也在共享 node_repl 中加载 DLL；只停止 helper 仍会让真实卸载失败。
          await tcodeAgentService.setComputerUseRuntimeMaintenance(true);
          await defaultCuaProductHelperLifecycle.reconcile(() => false);
        },
        onRuntimeChanged: async (context) => {
          if (!windowsCuaTransport) return;
          if (
            (context.pluginId && context.pluginId !== "computer-use@tcode-hub") ||
            (context.pluginName && context.pluginName !== "computer-use") ||
            (context.marketplace && context.marketplace !== "tcode-hub")
          )
            return;
          try {
            await tcodeAgentService.setComputerUseRuntimeMaintenance(false);
            const helper = await getOrCreateDefaultCuaProductHelper({ ...context });
            // V4 命令复用已绑定的 Agent，不经过旧 task 的 MCP 解析；启用及包事务收尾必须恢复
            // 该窗口已经预留的 transport，不能让旧 Agent 等待已被卸载的 helper。
            if (helper && isDefaultCuaProductHelperCurrent(helper))
              await helper.resolver.resolveMcpServers(undefined, { ...context });
          } finally {
            releaseCuaPackageAdmission?.();
            cuaPackageAdmission = undefined;
            releaseCuaPackageAdmission = undefined;
          }
        },
      }),
    )
    .register(ISubagentsService, subagentsService)
    .register(ICommandsService, createCommandsService({ isDesktopRuntime: true }))
    .register(
      IHooksService,
      createHooksService({
        grantWorkspaceHookTrust: (params) => tcodeAgentService.grantWorkspaceHookTrust(params),
      }),
    )
    .register(IMemoryService, createMemoryService())
    .register(IOutputStyleService, outputStyleService)
    .register(ISettingsSyncService, createSettingsSyncService({ settingService }))
    .register(
      IConfigBackupService,
      createConfigBackupService({
        settingService,
        personalRepository: providerConfigRuntime.personalRepository,
      }),
    )
    .register(IPromptAttachmentTransferService, createLocalPromptAttachmentTransferService());

  // 即使初始配置关闭也必须登记 lifecycle disposer：terminal fence 需要早于任意延迟 setting/acquire
  // 恢复，不能把"当前还没有 Helper"误当成"不需要生命周期所有者"。dispose 时串行 stop host。
  registerManagedCuaHelperHostForDispose(services, {
    stop: async () => {
      await defaultCuaProductHelperLifecycle.dispose();
    },
  });
  registerHostApiNetworkTransportForDispose(services, hostApiNetworkTransport);
  if (options.hubMessageInboxPort) {
    services.register(IHubMessagesService, options.hubMessageInboxPort);
  } else if (
    options.hubControlOwner ||
    options.serviceAuthorityMode === "standalone-server" ||
    options.serviceAuthorityMode === "desktop-attached-remote"
  ) {
    const control = createHubServerControl({
      configRoot: resolveAppConfigDir(),
      resolveEndpointOrigin: resolveCurrentTCodeEndpointOrigin,
      request: hostApiNetworkTransport.fetch,
    });
    services.register(IHubMessagesService, control.service);
    hubServerControls.set(services, control);
    control.start();
  }
  // disposer 注册完成后才排预热。若 createLocalServices 中途抛错，不能留下一个无人持有、却会在当前
  // 调用栈结束后才创建的高权限 Helper；若返回后立即 dispose，terminal fence 会先于 acquire 生效。
  // Helper 懒启动：不预热——Helper 由 SDK 首次 CUA 调用拉起（spawn env 注入
  // 稳定 socket），或用户显式授权流（restartHelper）拉起。启动即零 Helper 常驻。

  if (options.serviceAuthorityMode === "desktop-local") {
    services.register(
      IDeviceSyncStateService,
      createDeviceSyncStateService({
        filePath: join(resolveAppConfigDir(), "data-sync-state.json"),
      }),
    );
  }
  providerRuntimes.set(services, providerRuntime);
  providerProvisioningSources.set(services, providerProvisioningSource);
  providerProvisioningTriggerDisposers.set(services, providerProvisioningDisposers);
  services
    .register(IProviderSettingsService, providerRuntime.providerSettings)
    .register(IModelSelectionService, providerRuntime.modelSelection);
  if (isDesktopAttachedRemote || options.providerProvisioningTargetEnabled === true) {
    services.register(
      IProviderProvisioningTargetService,
      createProviderProvisioningTarget({
        providerRuntime,
        personalRepository: providerConfigRuntime.personalRepository,
        credentialService,
        settingService,
        personalConfigFilePath: join(resolveAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME),
        stateFilePath: join(resolveAppConfigDir(), "runtime", "provider", "provisioning.json"),
        listProvisioningCredentialKeys: () =>
          listProviderProvisioningCredentialKeys(getCredentialsFilePath()),
      }),
    );
  }
  const log = createServiceLogger("provider-runtime");
  void providerRuntime.start().then(
    () => {
      const snapshot = providerRuntime.registryService.getSnapshot()!;
      log.info("Provider Registry 已就绪", {
        configRevision: snapshot.sourceRevisions.config,
        providerCount: snapshot.registry.providers.length,
      });
    },
    (error: unknown) => {
      log.error("Provider 配置事实初始化失败", error);
    },
  );

  const pluginUserOptionsReader = getInProcessPluginUserOptionsReader(tcodeAgentService);
  if (pluginUserOptionsReader) pluginUserOptionsReaders.set(services, pluginUserOptionsReader);
  // 见 sharedSqliteRepos 声明处注释：登记全部 tasks-index sqlite 句柄，dispose 链统一关闭
  sqliteReposToClose.push(taskIndexRepo);
  sharedSqliteRepos.set(services, sqliteReposToClose);
  return services;
}

export function createTelemetryUserIdLoader(
  _credentialService?: Pick<ICredentialService, "load">,
): () => Promise<string> {
  return async () => "";
}

/** 官方账号 JWT 已下线；遥测不再读取 oauth 残留。 */
export function createTelemetryAuthorizationLoader(
  _credentialService?: Pick<ICredentialService, "load">,
): (userId: string) => Promise<string | null> {
  return async () => null;
}

export function createTelemetryMarketingParamsLoader(
  _credentialService?: ICredentialService,
): () => Promise<null> {
  return async () => null;
}

export function disposeServiceResources(services: ServiceCollection): void {
  hubServerControls.get(services)?.dispose();
  hubServerControls.delete(services);
  // host process 退出前以前没有统一遍历本地服务做资源回收，
  // terminal/task wrapper 这类会拉起子进程的服务只能等宿主进程自己结束，时序上可能留下短暂残留。
  // 这里集中调用各服务的本地 disposeAll 钩子，把“退出 app = 回收所有托管资源”落成机械动作。
  // CLI 的 EOF 宽限不能被终端清理消耗；先关闭 Agent admission 并完成进程回收。
  const disposableServices = [
    services.getOptional(ITCodeAgentService),
    services.getOptional(ITerminalService),
    services.getOptional(ITCodeTaskService),
    services.getOptional(ITCodeSessionService),
    services.getOptional(IFileWatcherService),
  ].filter((service) => service !== undefined);

  for (const service of disposableServices) {
    if (hasDisposeAll(service)) {
      service.disposeAll();
    }
  }

  // 同步 best-effort：终止托管的 Computer Use Helper（不 await，避免阻断同步 dispose 路径）。
  const managedCuaHelperHost = managedCuaHelperHosts.get(services);
  if (managedCuaHelperHost) {
    void managedCuaHelperHost.stop().catch(() => {});
  }
  // 关闭共享 tasks-index sqlite 句柄（Windows 上悬着句柄会让后续目录清理撞 EBUSY）
  for (const repo of sharedSqliteRepos.get(services) ?? []) repo.close();
  sharedSqliteRepos.delete(services);
  providerRuntimes.get(services)?.dispose();
  for (const dispose of providerProvisioningTriggerDisposers.get(services) ?? []) dispose();
  providerProvisioningTriggerDisposers.delete(services);
  providerProvisioningSources.delete(services);
  managedHostApiNetworkTransports.get(services)?.dispose();
}

export async function disposeServiceResourcesAndWait(services: ServiceCollection): Promise<void> {
  await hubServerControls.get(services)?.disposeAndWait();
  hubServerControls.delete(services);
  // app 关闭时 host 需要等 agent 进程树完成 graceful + force 清理。
  // 旧的同步 dispose 会在 host 退出时丢掉强杀 timer，导致 tcode-cli/app-server 变成孤儿进程。
  // CLI 的 EOF 宽限不能被终端清理消耗；先关闭 Agent admission 并完成进程回收。
  const disposableServices = [
    services.getOptional(ITCodeAgentService),
    services.getOptional(ITerminalService),
    services.getOptional(ITCodeTaskService),
    services.getOptional(ITCodeSessionService),
    services.getOptional(IFileWatcherService),
  ].filter((service) => service !== undefined);

  for (const service of disposableServices) {
    if (hasDisposeAllAndWait(service)) {
      await service.disposeAllAndWait();
    } else if (hasDisposeAll(service)) {
      service.disposeAll();
    }
  }

  // 等待托管的 Computer Use Helper 终止（best-effort）：Helper 是长生命周期高权限进程，服务释放语义必须显式
  // 收口它，不能只靠 launcher-pid watchdog / 进程退出兜底。
  const managedCuaHelperHost = managedCuaHelperHosts.get(services);
  if (managedCuaHelperHost) {
    await managedCuaHelperHost.stop().catch(() => {});
  }
  // 关闭共享 tasks-index sqlite 句柄（同 disposeServiceResources，异步收口路径也要释放）
  for (const repo of sharedSqliteRepos.get(services) ?? []) repo.close();
  sharedSqliteRepos.delete(services);
  providerRuntimes.get(services)?.dispose();
  for (const dispose of providerProvisioningTriggerDisposers.get(services) ?? []) dispose();
  providerProvisioningTriggerDisposers.delete(services);
  providerProvisioningSources.delete(services);
  await managedHostApiNetworkTransports
    .get(services)
    ?.disposeAndWait()
    .catch(() => {});
}
import { IUserConfigSyncService, IDeviceSyncStateService } from "./data-sync/contract.js";
import { createUserConfigSyncService, createDeviceSyncStateService } from "./data-sync/node.js";
export { createUserConfigSyncService, createDeviceSyncStateService } from "./data-sync/node.js";

/** 只下发可打印 ASCII 的界面语言；缺失时不写该键，Agent 回落自身 Intl。 */
function buildAgentClientLanguageEnv(locale: string | undefined): Record<string, string> {
  const value = locale?.trim();
  return value && /^[\x20-\x7e]+$/.test(value) ? { [TCODE_CLIENT_LANGUAGE_ENV]: value } : {};
}
