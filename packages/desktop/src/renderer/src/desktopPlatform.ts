import { recordArmsCustomEventForE2E } from "@tcode/ui";
import {
  DesktopCommandIds,
  buildLocalMediaPreviewUrl,
  resolveLocaleFromLanguageTag,
  type IPlatformService,
} from "@tcode/shared";

import { desktopBrowserPlatformBridge } from "./desktopBrowserPlatformBridge.js";
import { registerAppControlNavigationHandler } from "#src/app-control-navigation/renderer.js";
import { createDesktopPluginSandboxPlatform } from "./plugin-sandbox/desktopPluginSandboxPlatform.js";

export function createDesktopPlatform(options: {
  isLocalDevelopmentRuntime: boolean;
}): IPlatformService {
  return {
    onAppControlNavigation: (handler) =>
      registerAppControlNavigationHandler(
        {
          subscribe: (listener) => window.tcode.onAppControlNavigationMessage(listener),
          register: (generation) =>
            window.tcode.sendAppControlNavigation({ type: "register", generation }),
          unregister: (generation) =>
            window.tcode.sendAppControlNavigation({ type: "unregister", generation }),
          reply: (message) => window.tcode.sendAppControlNavigation({ type: "result", ...message }),
        },
        handler,
        crypto.randomUUID(),
      ),
    canOpenLocalFiles: true,
    canSelectFilePath: true,
    // preload 端口须经既有平台工厂注入，否则真实桌面会误判插件页面与网络设置不可用。
    pluginSandbox: createDesktopPluginSandboxPlatform(),
    createLocalMediaPreviewUrl: buildLocalMediaPreviewUrl,
    isLocalDevelopmentRuntime: options.isLocalDevelopmentRuntime,
    selectDirectory: () => window.tcode.selectDirectory(),
    updateDataBaseDir: window.tcode.updateDataBaseDir
      ? (dataBaseDir) => window.tcode.updateDataBaseDir!(dataBaseDir)
      : undefined,
    selectFile: () => window.tcode.selectFile(),
    selectFiles: () => window.tcode.selectFiles?.() ?? Promise.resolve([]),
    createTempTextAttachment: (payload) => window.tcode.createTempTextAttachment(payload),
    removeTempTextAttachment: (payload) =>
      window.tcode.removeTempTextAttachment
        ? window.tcode.removeTempTextAttachment(payload)
        : Promise.resolve(false),
    onRemoteConnectionLog: (handler) => window.tcode.onRemoteConnectionLog(handler),
    getRemoteConnectionOperation: window.tcode.getRemoteConnectionOperation
      ? (request) => window.tcode.getRemoteConnectionOperation!(request)
      : undefined,
    onRemoteSessionClosed: (handler) => window.tcode.onRemoteSessionClosed(handler),
    onWindowHostExited: (handler) => window.tcode.onWindowHostExited?.(handler) ?? (() => {}),
    activateOrSetWorkspace: (path) =>
      window.tcode.activateOrSetWorkspace?.(path) ?? Promise.resolve({ activated: false }),
    connectRemote: (remoteOptions, requestId, context) =>
      window.tcode.connectRemote(remoteOptions, requestId, context),
    cancelPendingRemoteConnection: (requestId) =>
      window.tcode.cancelPendingRemoteConnection?.(requestId) ?? Promise.resolve(),
    bindRemoteWorkspaceSessionContext: (context) =>
      window.tcode.bindRemoteWorkspaceSessionContext?.(context) ?? Promise.resolve(),
    disposeRemoteSession: (sessionId) => window.tcode.disposeRemoteSession(sessionId),
    getRemoteProviderProvisioningStatus: (params) =>
      window.tcode.getRemoteProviderProvisioningStatus(params),
    retryRemoteProviderProvisioning: (params) =>
      window.tcode.retryRemoteProviderProvisioning(params),
    isDockerAvailable: () => window.tcode.isDockerAvailable(),
    listWSLDistros: () => window.tcode.listWSLDistros(),
    listDockerContainers: () => window.tcode.listDockerContainers(),
    listSSHConfigAliases: () => window.tcode.listSSHConfigAliases(),
    loadMcpFromUserDirectory: (payload) => window.tcode.loadMcpFromUserDirectory(payload),
    saveMcpToUserDirectory: (payload) => window.tcode.saveMcpToUserDirectory(payload),
    migrateLegacyCommonMcp: (payload) => window.tcode.migrateLegacyCommonMcp(payload),
    openExternal: (url) => window.tcode.openExternal(url),
    openCommunity: () => window.tcode.executeDesktopCommand(DesktopCommandIds.OpenCommunity),
    canOpenCommunity: (locale) => window.tcode.canOpenCommunity(locale),
    openInFileManager: (path) => window.tcode.openInFileManager(path),
    openExternalFile: (path) => window.tcode.openExternalFile(path),
    openCuaPermissionOnboarding: window.tcode.openCuaPermissionOnboarding
      ? (permissionOptions) =>
          window.tcode.openCuaPermissionOnboarding?.(permissionOptions) ??
          Promise.resolve({ success: false, error: "not_supported" })
      : undefined,
    prepareCuaHelperPermissionDrag: window.tcode.prepareCuaHelperPermissionDrag
      ? () =>
          window.tcode.prepareCuaHelperPermissionDrag?.() ??
          Promise.resolve({ success: false, error: "not_supported" })
      : undefined,
    startCuaHelperPermissionDrag: window.tcode.startCuaHelperPermissionDrag
      ? () => window.tcode.startCuaHelperPermissionDrag?.()
      : undefined,
    onShareImport: (callback) => window.tcode.onShareImport?.(callback) ?? (() => {}),
    notifyRendererReady: () => window.tcode.notifyRendererReady(),
    reportTelemetryEvent: (payload) => window.tcode.reportTelemetryEvent(payload),
    reportArmsCustomEvent: (payload) => {
      recordArmsCustomEventForE2E(payload);
      return window.tcode.reportArmsCustomEvent(payload);
    },
    getRendererActionTraceConfig: window.tcode.getRendererActionTraceConfig
      ? () => window.tcode.getRendererActionTraceConfig!()
      : undefined,
    onRendererActionTraceConfigChanged: window.tcode.onRendererActionTraceConfigChanged
      ? (callback) => window.tcode.onRendererActionTraceConfigChanged!(callback)
      : undefined,
    reportLocalTtftBatch: (batch) => window.tcode.reportLocalTtftBatch(batch),
    reportRendererActionTraceBatch: window.tcode.reportRendererActionTraceBatch
      ? (batch) => window.tcode.reportRendererActionTraceBatch!(batch)
      : undefined,
    reportRendererHeapSample: window.tcode.reportRendererHeapSample
      ? (sample) => window.tcode.reportRendererHeapSample!(sample)
      : undefined,
    showTaskNotification: (payload) => window.tcode.showTaskNotification(payload),
    getHubMessageInbox: () => window.tcode.getHubMessageInbox?.() ?? Promise.resolve([]),
    getHubEndpointOrigin: () => window.tcode.getHubEndpointOrigin?.() ?? Promise.resolve(undefined),
    markHubMessageRead: (id) => window.tcode.markHubMessageRead?.(id) ?? Promise.resolve(),
    onHubMessageInboxChanged: (callback) =>
      window.tcode.onHubMessageInboxChanged?.(callback) ?? (() => {}),
    onOpenHubMessageInbox: (callback) =>
      window.tcode.onOpenHubMessageInbox?.(callback) ?? (() => {}),
    syncWindowTabs: (paths) => window.tcode.syncWindowTabs(paths),
    syncWindowUnreadCount: (count, projection) =>
      window.tcode.syncWindowUnreadCount(count, projection),
    syncActiveTaskSession: (sessionId) => window.tcode.syncActiveTaskSession(sessionId),
    syncAppSettings: (patch) => window.tcode.syncAppSettings?.(patch),
    setShortcutRecordingActive: (active) => window.tcode.setShortcutRecordingActive?.(active),
    onFocusTab: (handler) => window.tcode.onFocusTab(handler),
    onNewTab: (handler) => window.tcode.onNewTab(handler),
    onCloseActiveContextRequest: (handler) =>
      window.tcode.onCloseActiveContextRequest?.(handler) ?? (() => {}),
    onOpenBrowserUrl: (handler) => window.tcode.onOpenBrowserUrl?.(handler) ?? (() => {}),
    onBrowserViewScreenshotSurfacePrepare: (handler) =>
      window.tcode.onBrowserViewScreenshotSurfacePrepare?.(handler) ?? (() => {}),
    onBrowserViewScreenshotSurfaceRelease: (handler) =>
      window.tcode.onBrowserViewScreenshotSurfaceRelease?.(handler) ?? (() => {}),
    browserViewScreenshotSurfaceReady: (payload) =>
      window.tcode.browserViewScreenshotSurfaceReady?.(payload),
    ...desktopBrowserPlatformBridge,
    onNewTask: (handler) => window.tcode.onNewTask(handler),
    onOpenWorkspace: (handler) => {
      // 开发态或升级后的旧窗口可能仍运行未暴露 onOpenWorkspace 的 preload，
      // renderer 直接调用会在启动时崩溃。这里和 activateOrSetWorkspace 一样做兼容兜底，
      // 缺少该 bridge 时只禁用原生菜单回调，不影响应用继续打开。
      return window.tcode.onOpenWorkspace?.(handler) ?? (() => {});
    },
    onOpenWorkspacePath: (handler) => window.tcode.onOpenWorkspacePath?.(handler) ?? (() => {}),
    onOpenAttachmentPaths: (handler) => window.tcode.onOpenAttachmentPaths?.(handler) ?? (() => {}),
    onWindowFullscreenChanged: (handler) => window.tcode.onWindowFullscreenChanged(handler),
    getDesktopWindowChromeState: window.tcode.getDesktopWindowChromeState
      ? () => window.tcode.getDesktopWindowChromeState!()
      : undefined,
    onDesktopWindowChromeStateChanged: window.tcode.onDesktopWindowChromeStateChanged
      ? (handler) => window.tcode.onDesktopWindowChromeStateChanged!(handler)
      : undefined,
    getWindowControlsOverlayMetrics: () => window.tcode.getWindowControlsOverlayMetrics?.() ?? null,
    onWindowControlsOverlayChanged: (handler) =>
      window.tcode.onWindowControlsOverlayChanged?.(handler) ?? (() => {}),
    getDesktopZoomLevel: () =>
      window.tcode.getDesktopZoomLevel?.() ?? Promise.resolve({ zoomLevel: 0 }),
    onDesktopZoomLevelChanged: (handler) =>
      window.tcode.onDesktopZoomLevelChanged?.(handler) ?? (() => {}),
    onTaskNotificationClick: (handler) => window.tcode.onTaskNotificationClick(handler),
    showExtensionNotification: (payload) => window.tcode.showExtensionNotification(payload),
    onExtensionNotificationClick: (handler) => window.tcode.onExtensionNotificationClick(handler),
    exportLogs: () => window.tcode.exportLogs(),
    captureWindowScreenshot: () =>
      window.tcode.captureWindowScreenshot?.() ?? Promise.resolve(null),
    onUpdateReady: (callback) => window.tcode.onUpdateReady(callback),
    onUpdateCheckResult: (callback) => window.tcode.onUpdateCheckResult(callback),
    onUpdateStateChanged: (callback) => window.tcode.onUpdateStateChanged?.(callback) ?? (() => {}),
    getUpdateState: () =>
      window.tcode.getUpdateState?.() ?? Promise.resolve({ kind: "idle", enabled: true }),
    downloadUpdate: () => window.tcode.downloadUpdate?.() ?? Promise.resolve(),
    cancelUpdateDownload: () => window.tcode.cancelUpdateDownload?.() ?? Promise.resolve(),
    openUpdateStatusWindow: () => window.tcode.openUpdateStatusWindow?.() ?? Promise.resolve(),
    getAutoUpdatePreferences: () =>
      window.tcode.getAutoUpdatePreferences?.() ??
      Promise.resolve({ autoDownloadAndInstallUpdates: false }),
    setAutoDownloadAndInstallUpdates: (enabled) =>
      window.tcode.setAutoDownloadAndInstallUpdates?.(enabled) ?? Promise.resolve(),
    // 没有 preload 桥时视为当前环境不支持，必须返回可识别的失败（不带原因，由界面给出本地化提示），不能假装成功。
    setWindowsExplorerContextMenuEnabled: (enabled) =>
      window.tcode.setWindowsExplorerContextMenuEnabled?.(enabled) ??
      Promise.resolve({ success: false }),
    getDesktopSessionActivity: () =>
      window.tcode.getDesktopSessionActivity?.() ??
      Promise.resolve({ runningAgentSessionCount: 0 }),
    getTCodeStdioTapDevState: () =>
      window.tcode.getTCodeStdioTapDevState?.() ??
      Promise.resolve({ enabled: false, visible: false, logDir: "", statePath: "" }),
    onSettingsChanged: (callback) => window.tcode.onSettingsChanged?.(callback) ?? (() => {}),
    onApplicationLocaleChanged: (callback) =>
      window.tcode.onApplicationLocaleChanged?.(callback) ?? (() => {}),
    onPostUpdateReleaseNotes: (callback) => window.tcode.onPostUpdateReleaseNotes(callback),
    acknowledgePostUpdateReleaseNotes: (version) =>
      window.tcode.acknowledgePostUpdateReleaseNotes(version),
    skipUpdateVersion: (version) => window.tcode.skipUpdateVersion?.(version) ?? Promise.resolve(),
    quitAndInstallUpdate: () => window.tcode.quitAndInstallUpdate(),
    getInstalledEditors: (filePath) => window.tcode.getInstalledEditors(filePath),
    getFileApplications: window.tcode.getFileApplications
      ? (target) => window.tcode.getFileApplications!(target)
      : undefined,
    openFileWithApplication: window.tcode.openFileWithApplication
      ? (applicationId, target) => window.tcode.openFileWithApplication!(applicationId, target)
      : undefined,
    getApplicationIcon: (bundleId) =>
      window.tcode.getApplicationIcon?.(bundleId) ?? Promise.resolve(null),
    openInEditor: (editorId, path, editorOptions) =>
      window.tcode.openInEditor(editorId, path, editorOptions),
    executeDesktopCommand: (command) => window.tcode.executeDesktopCommand(command),
    setApplicationLocale: (locale) => window.tcode.setApplicationLocale(locale),
    setReplyLanguage: window.tcode.setReplyLanguage
      ? (language) => window.tcode.setReplyLanguage!(language)
      : undefined,
    getSystemLocale: () =>
      window.tcode.getSystemLocale?.() ??
      Promise.resolve(resolveLocaleFromLanguageTag(navigator.language)),
    getSystemLanguageTag: () =>
      window.tcode.getSystemLanguageTag?.() ?? Promise.resolve(navigator.language || null),
    setTitleBarTheme: (theme) => window.tcode.setTitleBarTheme(theme),
    getDeviceId: () =>
      (window as Window & { __TCODE_DEVICE_ID__?: string }).__TCODE_DEVICE_ID__ ?? "",
    onEmbeddedBrowserPermissionPrompt: (handler) =>
      window.tcode.onEmbeddedBrowserPermissionPrompt?.(handler) ?? (() => {}),
    resolveEmbeddedBrowserPermissionPrompt: (request) =>
      window.tcode.resolveEmbeddedBrowserPermissionPrompt?.(request),
    getEmbeddedBrowserSitePermissions: () =>
      window.tcode.getEmbeddedBrowserSitePermissions?.() ?? Promise.resolve({}),
    setEmbeddedBrowserSitePermission: (request) =>
      window.tcode.setEmbeddedBrowserSitePermission?.(request) ?? Promise.resolve({}),
    clearEmbeddedBrowserSitePermissions: () =>
      window.tcode.clearEmbeddedBrowserSitePermissions?.() ?? Promise.resolve({}),
    resetEmbeddedBrowserSitePermission: (request) =>
      window.tcode.resetEmbeddedBrowserSitePermission?.(request) ?? Promise.resolve({}),
  };
}
