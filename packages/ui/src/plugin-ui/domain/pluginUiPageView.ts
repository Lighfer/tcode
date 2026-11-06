import type { PluginSandboxHandle } from "@tcode/shared/mcp-apps";
import {
  PLUGIN_UI_CARD_DEFAULT_HEIGHT_PX,
  PLUGIN_UI_CARD_MIN_HEIGHT_PX,
  PLUGIN_UI_CARD_MAX_HEIGHT_PX,
} from "../contract.js";

/** 初始页面投影不含资源或会话事实；实际生命周期仍由调用方页面owner持有。 */
export function buildInitialPluginUiPageView(pageKey: string, reload: () => void) {
  return {
    pageKey,
    supported: true,
    phase: "idle" as const,
    handle: null,
    height: PLUGIN_UI_CARD_DEFAULT_HEIGHT_PX,
    error: null,
    appCapabilities: undefined,
    reload,
  };
}

/** 尺寸只受宿主边界与实际资源minFrameHeight约束，不从未挂载页面猜尺寸。 */
export function clampPluginUiCardHeight(next: number, handle: PluginSandboxHandle | null): number {
  const min = Math.max(PLUGIN_UI_CARD_MIN_HEIGHT_PX, handle?.resourceMeta?.minFrameHeight ?? 0);
  return Math.min(PLUGIN_UI_CARD_MAX_HEIGHT_PX, Math.max(min, next));
}
