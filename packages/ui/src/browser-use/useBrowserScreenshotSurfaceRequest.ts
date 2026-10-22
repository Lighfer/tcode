import { findScreenshotSurfaceTabForRender } from "@/browser-use/browserScreenshotSurface.js";
export { findScreenshotSurfaceTabForRender } from "@/browser-use/browserScreenshotSurface.js";
import { useEffect, useRef, useState } from "react";
import type {
  BrowserViewScreenshotSurfacePreparePayload,
  BrowserViewScreenshotSurfaceReleasePayload,
} from "@tcode/shared";
import { usePlatform } from "@/hooks/usePlatform.js";
import type { WorkspaceSidePaneTab } from "@/lib/workspaceSidePane.js";
import { logger } from "@/logger.js";

function matchesRequest(
  request: BrowserViewScreenshotSurfacePreparePayload,
  payload: BrowserViewScreenshotSurfaceReleasePayload,
): boolean {
  return (
    request.requestId === payload.requestId &&
    request.workspaceKey === payload.workspaceKey &&
    request.sessionId === payload.sessionId &&
    request.tabId === payload.tabId &&
    request.webContentsId === payload.webContentsId
  );
}

/** 仅保存已经匹配到本 Renderer 标签的瞬时截图请求，释放后恢复原布局。 */
export function useBrowserScreenshotSurfaceRequest(
  tabs: readonly WorkspaceSidePaneTab[],
): BrowserViewScreenshotSurfacePreparePayload | null {
  const platform = usePlatform();
  const [request, setRequest] = useState<BrowserViewScreenshotSurfacePreparePayload | null>(null);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  useEffect(() => {
    const disposePrepare = platform.onBrowserViewScreenshotSurfacePrepare?.((payload) => {
      // browser-use operation 会更新 tab registry；旧 effect 以 tabs 为依赖，
      // command 与 React effect cleanup 同时发生时会短暂移除 IPC listener，prepare 消息因此
      // 永久丢失并让后台截图等满 30 秒。listener 只随 platform 生命周期注册，匹配时读取最新 tabs。
      if (!findScreenshotSurfaceTabForRender(tabsRef.current, payload)) {
        logger.debug("[browser-use] 忽略非当前 renderer tab 的截图 surface prepare", {
          requestId: payload.requestId,
          tabId: payload.tabId,
        });
        return;
      }
      logger.debug("[browser-use] 接收截图 surface prepare", {
        requestId: payload.requestId,
        tabId: payload.tabId,
        webContentsId: payload.webContentsId,
      });
      setRequest((current) => {
        if (current && current.requestId !== payload.requestId) {
          logger.debug("[browser-use] 保留仍在准备中的截图 surface 请求", {
            requestId: current.requestId,
            tabId: current.tabId,
          });
          return current;
        }
        return payload;
      });
    });
    const disposeRelease = platform.onBrowserViewScreenshotSurfaceRelease?.((payload) => {
      setRequest((current) => {
        if (!current || !matchesRequest(current, payload)) {
          return current;
        }
        return null;
      });
    });
    return () => {
      disposePrepare?.();
      disposeRelease?.();
    };
  }, [platform]);

  return request;
}
