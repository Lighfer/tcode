import { ipcMain } from "electron";
import {
  PlatformChannels,
  type ChromeBrowserDataImportOptions,
  type EmbeddedBrowserSitePermissionUpdateRequest,
} from "@tcode/shared";
import { clearEmbeddedBrowserData, importChromeBrowserData } from "./browserDataManager.js";
import {
  clearEmbeddedBrowserSitePermissions,
  getEmbeddedBrowserSitePermissionSnapshot,
  removeEmbeddedBrowserSitePermission,
  removeEmbeddedBrowserSitePermissionOrigin,
  writeEmbeddedBrowserSitePermission,
} from "./embeddedBrowserSitePermissions.js";

export function registerBrowserDataIpcHandlers(
  logger: {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
  },
  options: { clearPluginBrowserData?: () => Promise<void> } = {},
) {
  ipcMain.handle(PlatformChannels.ImportChromeBrowserData, (_event, value: unknown) => {
    const requested = value as ChromeBrowserDataImportOptions | undefined;
    // renderer 只能为本次调用显式传 true；main 不接受或持久化其他授权形态。
    const allowElevatedChromeDecryption = requested?.allowElevatedChromeDecryption === true;
    return importChromeBrowserData({ allowElevatedChromeDecryption, logger });
  });
  ipcMain.handle(PlatformChannels.ClearEmbeddedBrowserData, async (_event, mode: unknown) => {
    if (mode !== "cache" && mode !== "all") {
      return { success: false, error: "invalid_clear_mode" };
    }
    const result = await clearEmbeddedBrowserData({ logger, mode });
    if (result.success && mode === "all") await options.clearPluginBrowserData?.();
    return result;
  });
  ipcMain.handle(PlatformChannels.GetEmbeddedBrowserSitePermissions, () =>
    getEmbeddedBrowserSitePermissionSnapshot(),
  );
  ipcMain.handle(
    PlatformChannels.SetEmbeddedBrowserSitePermission,
    async (_event, value: unknown) => {
      const request = value as EmbeddedBrowserSitePermissionUpdateRequest | undefined;
      if (
        !request ||
        typeof request.origin !== "string" ||
        !request.origin ||
        typeof request.permission !== "string" ||
        !request.permission ||
        (request.state !== "allow" && request.state !== "deny" && request.state !== "ask")
      ) {
        logger.warn("[browser-data] 已忽略格式错误的站点权限修改");
        return getEmbeddedBrowserSitePermissionSnapshot();
      }
      if (request.state === "ask") {
        await removeEmbeddedBrowserSitePermission(request.origin, request.permission);
      } else {
        await writeEmbeddedBrowserSitePermission(request.origin, request.permission, request.state);
      }
      logger.info("[embedded-browser-permission] 已更新站点权限", {
        permission: request.permission,
        state: request.state,
      });
      return getEmbeddedBrowserSitePermissionSnapshot();
    },
  );
  ipcMain.handle(PlatformChannels.ClearEmbeddedBrowserSitePermissions, async () => {
    await clearEmbeddedBrowserSitePermissions();
    logger.info("[embedded-browser-permission] 已清空站点权限");
    return getEmbeddedBrowserSitePermissionSnapshot();
  });
  ipcMain.handle(
    PlatformChannels.ResetEmbeddedBrowserSitePermission,
    async (_event, value: unknown) => {
      const request = value as { origin?: unknown } | undefined;
      if (!request || typeof request.origin !== "string" || !request.origin) {
        logger.warn("[browser-data] 已忽略格式错误的站点权限重置");
        return getEmbeddedBrowserSitePermissionSnapshot();
      }
      await removeEmbeddedBrowserSitePermissionOrigin(request.origin);
      // 来源参与授权状态定位，但不进入本地生产日志。
      logger.info("[embedded-browser-permission] 已重置站点权限");
      return getEmbeddedBrowserSitePermissionSnapshot();
    },
  );
}
