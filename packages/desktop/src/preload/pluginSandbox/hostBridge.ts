import { contextBridge, ipcRenderer } from "electron";
import { InternalChannels, PlatformChannels } from "@tcode/shared";
import type { PluginSandboxCaptureRequest } from "@tcode/shared/mcp-apps";
import { enableSandboxRetainedMoves } from "./retainedMoves.js";

export function installPluginSandboxHostBridge() {
  const supportsRetainedMove =
    contextBridge.executeInMainWorld({ func: enableSandboxRetainedMoves }) === true;
  /**
   * 插件 UI 沙箱：独立命名空间，不进 window.tcode。只暴露明确的沙箱操作；
   * 端口不能过 contextBridge，走下面的 window.postMessage transfer。
   */
  const pluginSandboxPreloadApi = {
    supportsRetainedMove,
    setExecutionActive: (sandboxId: string, initId: number, active: boolean) =>
      ipcRenderer.invoke(
        PlatformChannels.PluginSandboxExecutionActive,
        sandboxId,
        initId,
        active,
      ) as Promise<void>,
    onBrowserDataCleared: (handler: () => void) => {
      const listener = () => handler();
      ipcRenderer.on(InternalChannels.PluginSandboxBrowserDataCleared, listener);
      return () =>
        ipcRenderer.removeListener(InternalChannels.PluginSandboxBrowserDataCleared, listener);
    },
    refreshNetworkPolicy: () =>
      ipcRenderer.invoke(PlatformChannels.PluginSandboxRefreshNetworkPolicy) as Promise<void>,
    onNetworkPolicyChanged: (handler: () => void) => {
      const listener = () => handler();
      ipcRenderer.on(InternalChannels.PluginSandboxNetworkPolicyChanged, listener);
      return () =>
        ipcRenderer.removeListener(InternalChannels.PluginSandboxNetworkPolicyChanged, listener);
    },
    copyImage: (input: PluginSandboxCaptureRequest) =>
      ipcRenderer.invoke(PlatformChannels.PluginSandboxCopyImage, input) as Promise<void>,
    getOwnerWebContentsId: () =>
      ipcRenderer.invoke(PlatformChannels.PluginSandboxOwnerWebContentsId) as Promise<number>,
    disposeSandbox: (sandboxId: string, initId?: number) =>
      ipcRenderer.invoke(PlatformChannels.PluginSandboxDispose, sandboxId, initId) as Promise<void>,
    consumeUserGesture: (sandboxId: string) =>
      ipcRenderer.invoke(
        PlatformChannels.PluginSandboxConsumeUserGesture,
        sandboxId,
      ) as Promise<boolean>,
  };
  contextBridge.exposeInMainWorld("tcodePluginSandbox", pluginSandboxPreloadApi);

  ipcRenderer.on(
    InternalChannels.PluginSandboxPorts,
    (event, payload: { sandboxId?: unknown; initId?: unknown }) => {
      if (typeof payload?.sandboxId !== "string" || typeof payload?.initId !== "number") {
        return;
      }
      window.postMessage(
        {
          type: InternalChannels.PluginSandboxPorts,
          sandboxId: payload.sandboxId,
          initId: payload.initId,
        },
        "*",
        event.ports,
      );
    },
  );
  return pluginSandboxPreloadApi;
}

/** 沙箱全局类型沿实际安装结果派生，不扩大桥接能力。 */
export type PluginSandboxPreloadApi = ReturnType<typeof installPluginSandboxHostBridge>;
