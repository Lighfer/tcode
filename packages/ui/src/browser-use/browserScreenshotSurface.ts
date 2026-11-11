import type { BrowserViewScreenshotSurfacePreparePayload } from "@tcode/shared";
import type { CSSProperties } from "react";
import {
  resolveBrowserTabMainScopeSessionId,
  type BrowserSidePaneTab,
  type BrowserUseSidePaneTab,
  type WorkspaceSidePaneTab,
} from "@/lib/workspaceSidePane.js";

type ScreenshotSurfaceTab = BrowserSidePaneTab | BrowserUseSidePaneTab;

/**
 * 普通 webview 被 Agent 接管后仍保留原来的标签类型，避免重建 guest 丢失网页状态。
 * 两类标签都使用冻结的 workspace/远端/任务/tab 作用域匹配；主进程继续校验实际
 * guest、请求代际和回执。既有恢复标签的 browserGeneration 允许沿用同作用域匹配。
 */
export function findScreenshotSurfaceTabForRender(
  tabs: readonly WorkspaceSidePaneTab[],
  payload: BrowserViewScreenshotSurfacePreparePayload,
): ScreenshotSurfaceTab | undefined {
  const matchesScope = (tab: WorkspaceSidePaneTab): tab is ScreenshotSurfaceTab => {
    if (tab.type !== "browser" && tab.type !== "browser-use") return false;
    return (
      tab.workspaceKey === payload.workspaceKey &&
      (tab.remoteSessionId ?? "") === (payload.remoteSessionId ?? "") &&
      (tab.type === "browser" ? resolveBrowserTabMainScopeSessionId(tab) : tab.sessionId) ===
        payload.sessionId &&
      (tab.type === "browser" ? tab.id : tab.tabId) === payload.tabId
    );
  };
  return (
    tabs.find(
      (tab): tab is BrowserUseSidePaneTab =>
        tab.type === "browser-use" &&
        matchesScope(tab) &&
        tab.browserId === payload.browserId &&
        tab.browserGeneration === payload.browserGeneration,
    ) ?? tabs.find(matchesScope)
  );
}

/**
 * 同一份呈现规则用于 Agent 标签和被接管的普通标签，不改变选中状态或卸载 guest。
 * 面板收起时临时在窗口内保留近透明的合成层；opacity=0 或移到窗口外会让 Chromium
 * 丢弃 guest 的合成表面。正常截图按真实可见窗口 Fit，录制保留 unscaled 的原尺寸。
 */
export function resolveBrowserScreenshotSurfacePresentation(
  isSelected: boolean,
  request: BrowserViewScreenshotSurfacePreparePayload | null,
): { className: string; style: CSSProperties | undefined } {
  return {
    className: isSelected
      ? "relative z-10 flex"
      : request
        ? "pointer-events-none fixed z-0 flex overflow-hidden"
        : "hidden",
    style: request
      ? {
          position: "fixed",
          left: 0,
          top: 0,
          width: `${request.viewport.width}px`,
          height: `${request.viewport.height + 48}px`,
          maxWidth: request.surfaceScaleMode === "unscaled" ? undefined : "100vw",
          maxHeight: request.surfaceScaleMode === "unscaled" ? undefined : "100vh",
          pointerEvents: "none",
          opacity: 0.001,
        }
      : undefined,
  };
}
