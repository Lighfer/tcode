export type {
  EmbeddedBrowserPermissionDeviceOption,
  EmbeddedBrowserPermissionScreenOption,
  EmbeddedBrowserPermissionPromptEvent,
  EmbeddedBrowserPermissionResolution,
  EmbeddedBrowserPermissionResolveRequest,
  EmbeddedBrowserSitePermissionsSnapshot,
  EmbeddedBrowserSitePermissionUpdateRequest,
  EmbeddedBrowserSitePermissionResetRequest,
} from "./platform.js";
export * from "./subagent-profile.js";
export * from "./subagent-profile-parser.js";
export * from "./subagent-profile-frontmatter.js";
export * from "./subagent-runtime-config.js";
export * from "./tcode-session-content-profile.js";

export type {
  BrowserViewSurfaceScaleMode,
  DesktopZoomState,
  WindowControlsOverlayReadyPayload,
  WindowControlsOverlayMetrics,
  MaterializeWorkflowArtifactFileRequest,
  MaterializeWorkflowArtifactFileResult,
} from "./platform.js";
export type {
  FileBinaryPreview,
  FileEntry,
  FileMediaPreview,
  FileStat,
  FileTextSlice,
  FileWatchEvent,
  WorkspaceFileEntry,
  SystemInfo,
  AppSettings,
  ElectronReleaseChannel,
  IntegratedTerminalShellDialect,
  IntegratedTerminalShellOption,
  IntegratedTerminalShellSelection,
  Locale,
  LocalePreference,
  TCodeInteractionBehavior,
  TabId,
  TabState,
  ResourceUsageCategory,
  ResourceUsageBaseGroupKey,
  ResourceUsageProcess,
  HostResourceUsageProcess,
  ResourceUsageSnapshot,
  RemoteTargetSnapshot,
  RemoteWorkspaceSessionEntry,
  PersistedWorkspaceSessionEntry,
} from "./protocol.js";
export type { WorkspacePurpose } from "./workspacePurpose.js";
export { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "./protocol.js";
export {
  DISABLED_LOCALES,
  ENABLED_LOCALES,
  hasDisabledPersistedLocale,
  hasLegacyIncompatiblePersistedLocale,
  isEnabledLocale,
  isEnabledLocalePreference,
  isLocale,
  isLocaleDisabled,
  isLocalePreference,
  LOCALE_NATIVE_NAMES,
  resolveLocaleFromLanguageTag,
  resolvePersistedUiLocale,
  resolvePersistedUiLocalePreference,
  sanitizeLocale,
  sanitizeLocalePreference,
  toLegacyPersistedLocalePreference,
  toPersistedSettingsLocaleFields,
  toZhOrEnLocale,
} from "./locale.js";
export type {
  LegacyPersistedLocale,
  LegacyPersistedLocalePreference,
  PersistedSettingsLocaleFields,
} from "./locale.js";
export { TCODE_VERSION, TCODE_COMMIT, TCODE_BUILD_TIME } from "./version.js";
export type { HelloCapabilities, HelloMessage, HelloAckMessage } from "./handshake.js";
export type { ArmsRumEnv, TCodeEnv, TCodeProductFlavor } from "./env.js";
export {
  TCODE_HOST_ELECTRON_VERSION_ENV,
  TCODE_CUA_TERMINATION_REASON_SUPPORTED_ENV,
  TCODE_CUA_RUNTIME_LIFECYCLE_SUPPORTED_ENV,
} from "./env.js";
export type { RemoteAssetInstallMode } from "./remoteAssetInstallMode.js";
export type {
  RemoteResourcePackageId,
  RemoteResourcePackageSelection,
} from "./remoteResourcePackages.js";
export type {
  DockerConnectOptions,
  RemoteTarget,
  SSHConnectOptions,
  WSLConnectOptions,
} from "./remoteTarget.js";
export { stripRemoteTargetSecrets } from "./remoteTarget.js";
export { buildSshRemoteHostKey } from "./remoteSshHostKey.js";
export { buildRemoteEnvironmentKey } from "./remoteEnvironmentKey.js";
export type {
  ShortcutChannel,
  ShortcutCommandEntry,
  ShortcutCommandId,
  ParsedShortcutBinding,
} from "./shortcutCommands.js";
export {
  SHORTCUT_COMMANDS,
  getDefaultShortcutBindings,
  isValidShortcutBinding,
  normalizeShortcutKey,
  parseShortcutBinding,
  serializeShortcutBinding,
} from "./shortcutCommands.js";
export {
  TCODE_ENV,
  TCODE_PRODUCT_FLAVOR,
  TCODE_APP_VERSION_ENV,
  TCODE_BUILD_COMMIT_ID_ENV,
  TCODE_CLIENT_LANGUAGE_ENV,
  RUNTIME_TCODE_DEBUG,
  TCODE_TELEMETRY_REPORT_ENDPOINT,
  TCODE_ARMS_RUM_ENDPOINT,
  TCODE_TELEMETRY_ENABLED,
  mapTCodeEnvToArmsRumEnv,
  normalizeTCodeEnv,
  normalizeTCodeProductFlavor,
} from "./env.js";
export * from "./errors.js";
export type { SessionCreateSource } from "./sessionCreateSource.js";
export { resolveSafeEndpointHostname } from "./endpointHostname.js";
export * from "./rendererActionTrace.js";
export * from "./validation.js";
export * from "./api.js";
export * from "./tcode-protocol/index.js";
export * from "./account-provider-state.js";
// re-home：旧协议承重面的幸存文件（消费者继续走 barrel，零感知）
export * from "./tcode-protocol-legacy-types.js";
export * from "./tcode-task-types-core.js";
export * from "./task-realtime-core.js";
export * from "./remote-workspace-identity.js";
export * from "./tcode-api-retry-status.js";
export * from "./tcode-network-debug-status.js";
export * from "./tcode-session-visible-content.js";
export * from "./official-mcp-auth.js";
export * from "./official-mcp-tool-error.js";
export * from "./conversation-message-projection-policy.js";
export * from "./conversation-share.js";
export * from "./conversation-preview-artifacts.js";
export * from "./tcode-session-task-status.js";
export * from "./tcode-tool-projection-memory.js";
export * from "./tcode-slash-command-help.js";
export * from "./tcodeEndpoint.js";
export * from "./tcode-source-headers.js";
export * from "./tcode-agent-policy.js";
export * from "./tcode-media-policy.js";
export * from "./media-preview.js";
export * from "./plugin-display-name.js";
export * from "./tcode-agent-runtime.js";
export * from "./runtimeEnv.js";
export * from "./dynamic-workflow-feature.js";
export * from "./markdown-artifact-images.js";
export * from "./serviceAuthority.js";
export * from "./server-remote.js";

export interface ICredentialStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export * from "./test-ids.js";
export * from "./test-ids-workflow.js";
export * from "./channels.js";
export * from "./storage.js";
export * from "./credential-errors.js";
export * from "./desktopMenu.js";
export * from "./e2e-test-bridge.js";
export * from "./remoteAppConfig.js";
export * from "./helpAppConfig.js";
export * from "./remoteAssetInstallMode.js";
export * from "./onboardingRecord.js";
export * from "./remoteResourcePackages.js";
export * from "./plan-identity.js";
export {
  BROWSER_SCREENSHOT_SURFACE_PREPARE_TIMEOUT_MS,
  BROWSER_VIEW_DRAFT_SESSION_ID,
  BROWSER_VIEW_RESTORE_BOOTSTRAP_URL,
  LOCAL_MEDIA_PREVIEW_SCHEME,
  DesktopCommandIds,
  buildLocalMediaPreviewUrl,
  createOpenInEditorRemoteTarget,
} from "./platform.js";
export type {
  ArmsCustomEventPayload,
  ConfigureFinalArmsCustomEventE2ERequest,
  FinalArmsCustomEventE2EEntry,
  FinalArmsCustomEventPayload,
  RendererTelemetryEventPayload,
  TelemetryEventPayload,
  TelemetryRendererContext,
} from "./telemetry.js";
export {
  collectTelemetryRendererContext,
  resolveSafeTelemetryHostname,
  sanitizeTelemetryErrorMessage,
  sanitizeTelemetryEventDetail,
} from "./telemetry.js";
export type {
  RedactTelemetryTextOptions,
  TelemetryProviderIdentity,
  TelemetryProviderScope,
} from "./telemetryRedaction.js";
export {
  TELEMETRY_SAFE_BUILTIN_MODEL_IDS,
  TELEMETRY_TEXT_MAX_LENGTH,
  redactTelemetryText,
  redactTelemetryUrl,
  resolveTelemetryModelId,
  resolveTelemetryProviderScope,
  sanitizeTelemetryModelValue,
} from "./telemetryRedaction.js";
export * from "./remoteUsageTelemetry.js";
export * from "./sessionCreateTelemetry.js";
export type { LaunchMarks } from "./launchMarks.js";
export { LAUNCH_MARKS_QUERY_KEY, parseLaunchMarks, serializeLaunchMarks } from "./launchMarks.js";
export type {
  CancelPendingRemoteConnectionRequest,
  BindRemoteWorkspaceSessionContextRequest,
  BrowserTabResidencyState,
  BrowserViewCloseTabNotification,
  BrowserViewCloseTabRequest,
  BrowserViewPromoteDraftTabsRequest,
  BrowserViewOperationPayload,
  BrowserViewResidencyReportPayload,
  BrowserViewResidencyTransitionPayload,
  BrowserViewRestoredTabShell,
  BrowserViewRestoreTabsRequest,
  BrowserViewScreenshotSurfacePreparePayload,
  BrowserViewScreenshotSurfaceReadyPayload,
  BrowserViewScreenshotSurfaceReleasePayload,
  BrowserViewViewportChangedPayload,
  ChromeBrowserDataImportError,
  ChromeBrowserDataImportOptions,
  ChromeBrowserDataImportResult,
  ChromeExtensionBridgeStatus,
  ChromeExtensionDirectoryOpenResult,
  BrowserExtensionsPageOpenResult,
  ConnectRemoteRequest,
  CreateTempTextAttachmentRequest,
  CreateTempTextAttachmentResult,
  RemoveTempTextAttachmentRequest,
  SaveFileRequest,
  SaveFileResult,
  PrintPageToPdfResult,
  CaptureBrowserGuestPageClip,
  CaptureBrowserGuestPageRequest,
  CaptureBrowserGuestPageResult,
  DesktopCloseToTrayCapability,
  DesktopCommandId,
  CuaOsSupport,
  DesktopWindowChromeState,
  DesktopTitleBarTheme,
  DockerContainerInfo,
  EditorInfo,
  FileApplicationInfo,
  FileApplicationTarget,
  ApplicationIconInfo,
  ApplicationIconLocator,
  ApplicationIconRequest,
  BrowserGuestAttachRejectReason,
  BrowserGuestAttachResult,
  EmbeddedBrowserDataClearResult,
  EmbeddedBrowserOpenUrlRequest,
  IPlatformService,
  AppNavigationTarget,
  AppNavigationResult,
  AppNavigationHandler,
  WindowUnreadProjection,
  OpenInEditorRemoteTarget,
  OpenInEditorOptions,
  PostUpdateReleaseNotesPayload,
  RemoteConnectionRuntimeLog,
  RemoteSessionClosedEvent,
  RemoteServiceSession,
  SSHConfigAliasOption,
  TaskNotificationPayload,
  UpdateCheckResultPayload,
  UpdateStatePayload,
  WindowHostExitedEvent,
  WindowsExplorerContextMenuResult,
  WSLDistro,
  TCodeStdioTapDevState,
} from "./platform.js";
export type {
  CuaAccessibilitySettingsResult,
  CuaPermissionKind,
  OpenCuaPermissionOnboardingOptions,
  PrepareCuaHelperPermissionDragResult,
} from "./cuaAccessibilitySettings.js";
export type { TCodeTaskCreateResult } from "./tcode-task-types.js";
export * from "./tcode-task-types.js";
export * from "./automation-types.js";
export * from "./off-peak-types.js";
export * from "./background-task-control-merge.js";
export * from "./background-task-controls.js";
export * from "./background-task-notifications.js";
export * from "./background-bash-jobs.js";
export * from "./tcode-agent-model-state.js";
export * from "./task-realtime.js";
export { formatTimestamp, formatLogPrefix } from "./log-format.js";
export * from "./model-provider-types.js";
export * from "./model-provider-family.js";
export * from "./provider-family-connection-selection.js";
export * from "./prompt-enhance.js";
export * from "./provider-provisioning.js";
export * from "./custom-model-value.js";
export * from "./model-selection-types.js";
export * from "./model-selection-key.js";
export * from "./model-selection.js";
export * from "./legacy-model-provider-identity.js";
export * from "./official-glm-model-id.js";
export * from "./skills-types.js";
export * from "./skill-sync.js";
export * from "./mcp-sync.js";
export * from "./plugin-sync.js";
export * from "./remote-sync.js";
export * from "./plugin-types.js";
export * from "./subagents-types.js";
export * from "./settings-source.js";
export * from "./settings-errors.js";
export * from "./app-runtime-preferences.js";
export * from "./command-types.js";
export * from "./plugin-marketplaces.js";
export * from "./lineChangeStat.js";
export * from "./process-names.js";
export * from "./mcp.js";
export * from "./runtime-tool-runtime.js";
export * from "./git.js";
export * from "./assistant-message-parts.js";
export * from "./tcodePersistedMessageMerge.js";
export * from "./assistant-presentation.js";
export * from "./tool-call-summary.js";
export * from "./tool-identity.js";
export * from "./streaming-tool-input-preview.js";
export * from "./tool-plan-adapter.js";
export * from "./permission-request-preview.js";
export * from "./settings-sync.js";
export * from "./config-backup.js";
export * from "./uuid.js";
export * from "./usage-stats.js";
export * from "./sessionResidentPolicy.js";
export * from "./forceUpdate.js";
export * from "./intranetProbe.js";
export * from "./intranetDefaults.js";
export * from "./hooks.js";
export * from "./workspaceSessionRestore.js";
export * from "./skill-scan-policy.js";
export * from "./browser-use/index.js";

export * from "./coding-plan-reset.js";
export {
  parseSubagentMarkdownSelection,
  formatSubagentMarkdownModel,
} from "./subagent-markdown-selection.js";
export * from "./memoryDiagnostics.js";
export * from "./database-startup.js";
export * from "./processResourceTelemetry.js";
export * from "./execution-state.js";

export { bashOutputDisplaySchema } from "./bash-output-display.js";

export * from "./localTtft.js";
export * from "./pluginStoreOrder.js";
export * from "./clientConfig.js";
export * from "./pluginStoreOrdering.js";
export * from "./session-debug.js";
export * from "./hub-message.js";
export * from "./hub-usage.js";
export {
  isTokenCountKeyName,
  redactDiagnosticLogText,
  redactFeedbackText,
  sanitizeSensitiveLogChunk,
  scanPrivateKeyBlockOpenState,
} from "./feedback-privacy/index.js";

export * from "./memory.js";

export * from "./output-style.js";
export * from "./work-mode.js";

export * from "./attachment-source.js";
export * from "./plugin-store-visibility.js";

export * from "./conversationSelection.js";

export * from "./networkCapture.js";

export {
  getRemoteTransferProgressKey,
  normalizeRemoteConnectionLogMessage,
  sanitizeRemoteConnectionLog,
} from "./remoteConnectionLog.js";
export * from "./remoteOperationLog.js";

export * from "./conversation-share-content.js";
export * from "./conversation-share-tool-presentation.js";
export {
  USER_INSTRUCTIONS_MAX_BYTES,
  USER_INSTRUCTIONS_TOO_LARGE_ERROR_CODE,
} from "./userInstructions.js";

export { BROWSER_LOCAL_PREVIEW_SCHEME, browserPreviewSourceUrl } from "./platform.js";
