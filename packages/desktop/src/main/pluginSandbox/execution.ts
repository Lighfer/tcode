import { ipcMain, type WebContents } from "electron";
import { PlatformChannels } from "@tcode/shared";
import type { PluginSandboxRegistryPort } from "./contract.js";
import type { DesktopBrowserScreenshotActivityController } from "../browserView/browserScreenshotActivityController.js";

/** Main沙箱活动租约适配；只维护本机guest资源引用，不保存任务/会话或另一份沙箱登记。 */
export function createPluginSandboxExecution(input: {
  registry: PluginSandboxRegistryPort;
  getGuest(id: string): WebContents | undefined;
  activity: Pick<DesktopBrowserScreenshotActivityController, "acquire">;
  windowId(guest: WebContents): number | undefined;
}) {
  const executions = new Map<string, { lease?: ReturnType<typeof input.activity.acquire> }>();
  const release = (id: string) => {
    executions.get(id)?.lease?.release();
    executions.delete(id);
  };
  const sync = (id: string) => {
    const state = executions.get(id),
      guest = input.getGuest(id);
    if (!state || state.lease || !guest || guest.isDestroyed() || guest.isLoadingMainFrame())
      return;
    const windowId = input.windowId(guest);
    if (windowId === undefined) return;
    state.lease = input.activity.acquire({
      windowId,
      webContentsId: guest.id,
      requestId: id,
      reason: "plugin-execution",
    });
    // 仅低频推进显式后台页面；不能全局关闭Chromium后台节流。
    state.lease?.markPrepared?.();
    state.lease?.invalidated?.addEventListener(
      "abort",
      () => {
        if (executions.get(id) === state) release(id);
      },
      { once: true },
    );
  };
  ipcMain.handle(
    PlatformChannels.PluginSandboxExecutionActive,
    (event, id: unknown, initId: unknown, active: unknown) => {
      if (typeof id !== "string" || typeof initId !== "number" || typeof active !== "boolean")
        throw new Error("插件后台活动参数无效");
      const record = input.registry.get(id);
      if (
        !record ||
        record.ownerWebContentsId !== event.sender.id ||
        record.initId !== initId ||
        record.contentKind === "gen-ui"
      )
        throw new Error("插件后台活动实例已失效");
      if (!active) return release(id);
      if (!executions.has(id)) executions.set(id, {});
      sync(id);
    },
  );
  return {
    /** 早于加载完成的请求留在同一资源表，真实did-stop-loading后才取得活动租约。 */
    attached(id: string, guest: WebContents) {
      guest.on("did-stop-loading", () => sync(id));
      guest.once("destroyed", () => {
        if (input.getGuest(id) === guest) release(id);
      });
    },
    /** 撤销登记或清理时幂等归还当前原生租约。 */
    release,
  };
}
