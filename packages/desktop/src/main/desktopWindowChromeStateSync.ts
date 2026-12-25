import type { BrowserWindow } from "electron";
import { PlatformChannels } from "@tcode/shared";
import { resolveDesktopWindowChromeState } from "./desktopWindowChromeState.js";
import { attachLinuxWindowTransformState, isWindowTransforming } from "./desktopWindowTransform.js";

/** 把当前窗口 chrome 状态发送给 renderer；窗口销毁后不再发送。 */
export function syncDesktopWindowChromeState(
  targetWindow: BrowserWindow,
  platform: NodeJS.Platform = process.platform,
): void {
  if (targetWindow.isDestroyed()) return;
  targetWindow.webContents.send(
    PlatformChannels.DesktopWindowChromeStateChanged,
    resolveDesktopWindowChromeState(
      targetWindow.isMaximized(),
      platform,
      undefined,
      isWindowTransforming(targetWindow),
    ),
  );
}

/** 挂载最大化/取消最大化/Linux 拖动缩放的状态同步，返回后同一窗口的事件都会触发 renderer 更新。 */
export function attachDesktopWindowChromeStateSync(
  targetWindow: BrowserWindow,
  platform: NodeJS.Platform = process.platform,
): void {
  const sync = () => syncDesktopWindowChromeState(targetWindow, platform);
  targetWindow.on("maximize", sync);
  targetWindow.on("unmaximize", sync);
  attachLinuxWindowTransformState(targetWindow, sync, platform);
}
