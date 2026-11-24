import type { CaptureBrowserGuestPageRequest, CaptureBrowserGuestPageResult } from "@tcode/shared";
import type { WebElementRect } from "@/lib/webElementContext.js";

// 选元素带截图：renderer 侧 <webview>.capturePage() 会让 renderer 原生崩溃，
// 因此与导出 PNG 一样交给 main 取帧裁剪。

const READ_VIEWPORT_AFTER_PAINT_SCRIPT = `new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    resolve({ width: window.innerWidth, height: window.innerHeight });
  }));
})`;

export interface BrowserElementScreenshotWebview {
  getWebContentsId(): number;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
}

function readViewport(value: unknown): { width: number; height: number } | null {
  if (typeof value !== "object" || value === null) return null;
  const { width, height } = value as { width?: unknown; height?: unknown };
  return typeof width === "number" && typeof height === "number" && width > 0 && height > 0
    ? { width, height }
    : null;
}

/** 裁剪内置浏览器页面上选中元素的截图区域。 */
export async function captureBrowserElementScreenshot({
  captureGuestPage,
  rect,
  webview,
}: {
  captureGuestPage: (
    request: CaptureBrowserGuestPageRequest,
  ) => Promise<CaptureBrowserGuestPageResult>;
  rect: WebElementRect;
  webview: BrowserElementScreenshotWebview;
}): Promise<ArrayBuffer | null> {
  const webContentsId = webview.getWebContentsId();
  if (!(webContentsId > 0)) return null;
  const viewport = readViewport(await webview.executeJavaScript(READ_VIEWPORT_AFTER_PAINT_SCRIPT));
  if (!viewport) return null;
  const result = await captureGuestPage({
    webContentsId,
    clip: {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
    },
  });
  if (!result.success || !result.data) throw new Error(result.error ?? "capture_failed");
  return result.data;
}
