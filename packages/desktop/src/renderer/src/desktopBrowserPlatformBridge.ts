import type { IPlatformService } from "@tcode/shared";

type DesktopBrowserPlatformBridge = Pick<
  IPlatformService,
  | "onBrowserViewDownloadStarted"
  | "browserViewLoadUrl"
  | "resolveBrowserPreviewSource"
  | "onBrowserViewReady"
  | "onBrowserViewOperation"
  | "onBrowserViewViewportChanged"
  | "onBrowserViewVisibility"
  | "onBrowserViewCloseTab"
  | "onBrowserViewSuspend"
  | "onBrowserViewRestore"
  | "browserViewAttachGuest"
  | "browserViewDetachGuest"
  | "browserViewCloseTab"
  | "browserViewReportResidency"
  | "browserViewPromoteDraftTabs"
  | "browserViewSuspendReady"
  | "browserViewEnsureResident"
  | "browserViewRestoreTabs"
  | "browserViewUpdateViewport"
  | "importChromeBrowserData"
  | "clearEmbeddedBrowserData"
  | "getPathForFile"
  | "saveFile"
  | "printPageToPdf"
  | "captureBrowserGuestPage"
  | "getChromeExtensionBridgeStatus"
  | "onChromeExtensionBridgeStatusChanged"
  | "openChromeExtensionDirectory"
  | "openBrowserExtensionsPage"
>;

// Rebase 集成：browser bridge 若继续内联在 renderer 入口，会让入口越过 max-lines 门禁。
// 独立对象只做 preload 委托与旧 bridge 兼容兜底，不持有 Browser 业务状态。
export const desktopBrowserPlatformBridge = {
  getPathForFile: (file) =>
    file instanceof File ? (window.tcode.getPathForFile?.(file) ?? null) : null,
  saveFile: (payload) =>
    window.tcode.saveFile?.(payload) ?? Promise.resolve({ success: false, error: "not_supported" }),
  // 条件定义而非兜底返回失败：UI 靠方法是否存在做能力检测，旧 preload 下必须保持 undefined
  printPageToPdf: window.tcode.printPageToPdf ? () => window.tcode.printPageToPdf!() : undefined,
  onBrowserViewDownloadStarted: (handler) =>
    window.tcode.onBrowserViewDownloadStarted?.(handler) ?? (() => {}),
  captureBrowserGuestPage: window.tcode.captureBrowserGuestPage
    ? (payload) => window.tcode.captureBrowserGuestPage!(payload)
    : undefined,
  browserViewLoadUrl: (payload) =>
    window.tcode.browserViewLoadUrl?.(payload) ??
    Promise.reject(new Error("Browser navigation is unavailable")),
  // 旧 preload 没有该通道时按「还原不了」处理：特权动作不执行，不退回到按页面地址解码。
  resolveBrowserPreviewSource: (url) =>
    window.tcode.resolveBrowserPreviewSource?.(url) ?? Promise.resolve(null),
  onBrowserViewReady: (handler) => window.tcode.onBrowserViewReady?.(handler) ?? (() => {}),
  onBrowserViewOperation: (handler) => window.tcode.onBrowserViewOperation?.(handler) ?? (() => {}),
  onBrowserViewViewportChanged: (handler) =>
    window.tcode.onBrowserViewViewportChanged?.(handler) ?? (() => {}),
  onBrowserViewVisibility: (handler) =>
    window.tcode.onBrowserViewVisibility?.(handler) ?? (() => {}),
  onBrowserViewCloseTab: (handler) => window.tcode.onBrowserViewCloseTab?.(handler) ?? (() => {}),
  onBrowserViewSuspend: (handler) => window.tcode.onBrowserViewSuspend?.(handler) ?? (() => {}),
  onBrowserViewRestore: (handler) => window.tcode.onBrowserViewRestore?.(handler) ?? (() => {}),
  browserViewAttachGuest: (payload) =>
    window.tcode.browserViewAttachGuest?.(payload) ??
    Promise.resolve({ ok: false, reason: "not-found", recoveryRequested: false }),
  browserViewDetachGuest: (payload) =>
    window.tcode.browserViewDetachGuest?.(payload) ?? Promise.resolve(false),
  browserViewCloseTab: (payload) =>
    window.tcode.browserViewCloseTab?.(payload) ?? Promise.resolve(),
  browserViewReportResidency: (payload) =>
    window.tcode.browserViewReportResidency?.(payload) ?? Promise.resolve(),
  browserViewPromoteDraftTabs: (payload) =>
    window.tcode.browserViewPromoteDraftTabs?.(payload) ?? Promise.resolve([]),
  browserViewSuspendReady: (payload) =>
    window.tcode.browserViewSuspendReady?.(payload) ?? Promise.resolve(),
  browserViewEnsureResident: (payload) =>
    window.tcode.browserViewEnsureResident?.(payload) ?? Promise.resolve(),
  browserViewRestoreTabs: (payload) =>
    window.tcode.browserViewRestoreTabs?.(payload) ?? Promise.resolve([]),
  browserViewUpdateViewport: (payload) =>
    window.tcode.browserViewUpdateViewport?.(payload) ?? Promise.resolve(),
  importChromeBrowserData: (options) =>
    window.tcode.importChromeBrowserData?.(options) ??
    Promise.resolve({
      success: false,
      cookies: { imported: 0, skipped: 0, failed: 0 },
      localStorage: {
        originsImported: 0,
        entriesImported: 0,
        originsSkipped: 0,
        originsFailed: 0,
      },
      error: "chrome_browser_data_import_unavailable",
    }),
  clearEmbeddedBrowserData: (mode) =>
    window.tcode.clearEmbeddedBrowserData?.(mode) ??
    Promise.resolve({ success: false, error: "unsupported" }),
  getChromeExtensionBridgeStatus: window.tcode.getChromeExtensionBridgeStatus
    ? () => window.tcode.getChromeExtensionBridgeStatus!()
    : undefined,
  onChromeExtensionBridgeStatusChanged: window.tcode.onChromeExtensionBridgeStatusChanged
    ? (callback) => window.tcode.onChromeExtensionBridgeStatusChanged!(callback)
    : undefined,
  openChromeExtensionDirectory: window.tcode.openChromeExtensionDirectory
    ? () => window.tcode.openChromeExtensionDirectory!()
    : undefined,
  openBrowserExtensionsPage: window.tcode.openBrowserExtensionsPage
    ? (browser) => window.tcode.openBrowserExtensionsPage!(browser)
    : undefined,
} satisfies DesktopBrowserPlatformBridge;
