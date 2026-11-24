import type { WebPreferences } from "electron";
import { EMBEDDED_BROWSER_PARTITION } from "./embeddedBrowserPartition.js";

export type EmbeddedBrowserWebviewAttachDecision =
  | { ok: true; popupSessionStorageTransferId?: string }
  | {
      ok: false;
      reason: "unexpected-partition" | "unexpected-webpreferences-partition" | "unsupported-url";
    };

/**
 * 硬化内置浏览器通用 `<webview>` guest 配置，并强制锁定到内置浏览器专用 partition。
 *
 * 只有 `EMBEDDED_BROWSER_PARTITION` 上安装了权限请求拦截与 `file://` 阻断；
 * 必须拒绝非预期 `params.partition` 与伪造 `webPreferences.partition`，避免退回 `defaultSession`。
 */
export function configureEmbeddedBrowserWebviewGuest(input: {
  webPreferences: WebPreferences;
  params: Record<string, string>;
  preloadPath: string;
  hostWebContentsId: number;
  canAttachPopupSessionStorage: (transferId: string, hostWebContentsId: number) => boolean;
  isAllowedUrl: (url: string) => boolean;
}): EmbeddedBrowserWebviewAttachDecision {
  const { webPreferences, params } = input;
  const targetUrl = params.src ?? "about:blank";
  const webPreferencesWithPartition = webPreferences as WebPreferences & { partition?: unknown };
  const requestedWebPreferencesPartition = webPreferencesWithPartition.partition;
  delete params.webpreferences;

  if (params.partition !== EMBEDDED_BROWSER_PARTITION) {
    delete webPreferencesWithPartition.partition;
    return { ok: false, reason: "unexpected-partition" };
  }

  if (
    requestedWebPreferencesPartition !== undefined &&
    requestedWebPreferencesPartition !== EMBEDDED_BROWSER_PARTITION
  ) {
    delete webPreferencesWithPartition.partition;
    return { ok: false, reason: "unexpected-webpreferences-partition" };
  }

  webPreferences.preload = input.preloadPath;
  webPreferences.contextIsolation = true;
  webPreferences.nodeIntegration = false;
  webPreferences.nodeIntegrationInSubFrames = true;
  webPreferences.sandbox = true;

  // webpreferences 在 guest 创建时送到 main；网页无法给自己追加可信 preload 参数。
  // 只接受本宿主尚未绑定的标识，删除原始自定义字段，避免它成为不受控的 Electron 偏好。
  const popupPreferences = webPreferences as typeof webPreferences & {
    tcodepopupinheritance?: unknown;
  };
  const requestedTransferId = popupPreferences.tcodepopupinheritance;
  delete popupPreferences.tcodepopupinheritance;
  const popupSessionStorageTransferId =
    typeof requestedTransferId === "string" &&
    input.canAttachPopupSessionStorage(requestedTransferId, input.hostWebContentsId)
      ? requestedTransferId
      : undefined;
  const argumentPrefix = "--tcode-popup-session-storage=";
  webPreferences.additionalArguments = (webPreferences.additionalArguments ?? []).filter(
    (argument) => !argument.startsWith(argumentPrefix),
  );
  if (popupSessionStorageTransferId) {
    webPreferences.additionalArguments.push(argumentPrefix + popupSessionStorageTransferId);
  }

  delete params.preload;
  delete params.nodeintegration;
  // nodeIntegrationInSubFrames 是 guest 创建期偏好；派生 WebPreferences 与原始 attach
  // 参数都固定为 true，确保发生真实导航的子 frame 在网页脚本前加载同一 preload。
  // 无 src 的继承型空 frame 不触发 preload，由 preload 内的同源 frame 观察器接管。
  params.nodeintegrationinsubframes = "true";
  delete params.disablewebsecurity;
  delete params.allowpopups;

  // webview 内 target=_blank/window.open 如果完全禁用 popup 会表现为点击无响应；
  // 如果放任 Electron 默认处理，又会创建脱离 TCode 的 BrowserWindow。这里由宿主重新打开
  // allowpopups，并在 did-attach-webview 中用 setWindowOpenHandler 统一 deny 默认窗口创建，
  // 再把合法 URL 路由到内部 Browser tab 或系统浏览器。
  params.allowpopups = "true";

  if (!input.isAllowedUrl(targetUrl)) {
    delete webPreferencesWithPartition.partition;
    return { ok: false, reason: "unsupported-url" };
  }

  // Electron 在 will-attach-webview 之后依据 webPreferences.partition 为 guest 绑定 Session。
  webPreferencesWithPartition.partition = EMBEDDED_BROWSER_PARTITION;
  return { ok: true, popupSessionStorageTransferId };
}
