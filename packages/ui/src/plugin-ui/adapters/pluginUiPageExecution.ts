import type { McpUiAppCapabilities } from "@modelcontextprotocol/ext-apps/app-bridge";
import type { PluginSandboxPlatformPort } from "@tcode/shared/mcp-apps";
import { logger } from "@/logger.js";
import { appAllowsDisplayMode } from "../domain/buildPluginUiHostContext.js";
import type { UsePluginUiHostResult } from "./pluginUiHostTypes.js";
import type { createPluginUiPagePlane } from "./pluginUiPagePlane.js";

/** 页面执行投影适配；原页面owner提供当前事实，本层只去重原生请求并管理visibility监听。 */
export function createPluginUiPageExecution(input: {
  plane: ReturnType<typeof createPluginUiPagePlane>;
  platform: PluginSandboxPlatformPort;
  read(): {
    controller: boolean;
    snapshot: UsePluginUiHostResult;
    visible: boolean;
    preferredDisplayMode?: "inline" | "fullscreen" | "pip";
  };
  ensure(): void;
}) {
  let executionKey = "";
  let disposed = false;
  const sync = () => {
    const state = input.read();
    const active =
      state.controller && state.snapshot.handle?.resourceMeta?.backgroundRetention === true;
    // 冷启动也要有可挂载表面才能握手，运行后未声明的页面恢复普通隐藏策略。
    input.plane.setExecutionActive(
      active || (state.controller && state.snapshot.phase !== "running"),
    );
    const handle = state.snapshot.handle;
    if (!handle || !input.platform.setExecutionActive) return;
    const background = active && (!state.visible || document.hidden);
    const key = `${handle.sandboxId}:${handle.initId}:${background}`;
    if (executionKey === key) return;
    executionKey = key;
    void input.platform
      .setExecutionActive(handle.sandboxId, handle.initId, background)
      .catch((error: unknown) => {
        if (!disposed && input.read().snapshot.handle === handle)
          logger.warn("[plugin-ui] 后台活动设置失败", { error: String(error) });
      });
  };
  const visible = () => {
    if (!document.hidden && input.plane.hasVisibleAnchor()) input.ensure();
    sync();
  };
  document.addEventListener("visibilitychange", visible);
  return {
    sync,
    /** 页面握手声明是硬边界，偏好/锚点变化不能重新加入不支持的模式。 */
    capabilities(capabilities: McpUiAppCapabilities | undefined) {
      input.plane.setAllowedDisplayModes(
        capabilities === undefined
          ? []
          : (["inline", "fullscreen"] as const).filter((mode) =>
              appAllowsDisplayMode(capabilities, mode, input.read().preferredDisplayMode),
            ),
      );
    },
    /** 回收只复位执行投影，原生租约由Main撤销登记的同一资源路径释放。 */
    reset() {
      input.plane.setExecutionActive(false);
      input.plane.setAllowedDisplayModes([]);
      executionKey = "";
    },
    /** 页面owner决定生命周期终点，此处只解除本层监听。 */
    dispose() {
      disposed = true;
      document.removeEventListener("visibilitychange", visible);
    },
  };
}
