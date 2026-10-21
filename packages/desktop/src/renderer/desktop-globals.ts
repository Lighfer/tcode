import type { DesktopPreloadApi } from "../preload/index.js";
import type { PluginSandboxPreloadApi } from "../preload/pluginSandbox/hostBridge.js";
/** 桌面专用全局声明从 preload 真正暴露的对象派生，业务 UI 仍通过平台服务访问。 */
declare global {
  interface Window {
    tcode: DesktopPreloadApi;
    tcodePluginSandbox: PluginSandboxPreloadApi;
  }
}
export {};
