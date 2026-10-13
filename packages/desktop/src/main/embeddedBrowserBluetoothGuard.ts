import type { WebContents } from "electron";
import type { EmbeddedBrowserPermissionDeviceOption } from "@tcode/shared";
import {
  EMBEDDED_BROWSER_PERMISSION_LOG_TAG as LOG_TAG,
  originFromUrl,
  type EmbeddedBrowserDevicePickerSession,
} from "./embeddedBrowserPermissionPolicy.js";
import { readDeviceOptions } from "./embeddedBrowserDeviceOptions.js";

import {
  getEmbeddedBrowserPermissionRevision,
  getEmbeddedBrowserSitePermission,
} from "./embeddedBrowserSitePermissions.js";

/** 蓝牙扫描沿用上游选择器；选择归发起页面，渐进扫描回调只结算一次。 */
export function installEmbeddedBrowserBluetoothDeviceGuard(
  guestWebContents: Pick<WebContents, "getURL" | "id" | "on"> &
    Partial<Pick<WebContents, "isDestroyed">>,
  log: (...args: unknown[]) => void = console.info,
  options: {
    devicePicker?: (input: {
      origin: string;
      permission: string;
      devices: EmbeddedBrowserPermissionDeviceOption[];
      hostWebContentsId?: number;
      guestWebContentsId?: number;
    }) => EmbeddedBrowserDevicePickerSession;
    hostWebContentsId?: number;
  } = {},
): void {
  type Pending = {
    picker: EmbeddedBrowserDevicePickerSession;
    origin: string;
    url: string;
    revision: string;
    devices: EmbeddedBrowserPermissionDeviceOption[];
    callbacks: Set<(deviceId: string) => void>;
    settled: boolean;
  };
  let pending: Pending | undefined;
  const settle = (request: Pending, deviceId: string) => {
    if (request.settled) return;
    request.settled = true;
    if (pending === request) pending = undefined;
    for (const callback of request.callbacks) {
      try {
        callback(deviceId);
      } catch {
        log("蓝牙设备请求回调失败");
      }
    }
    request.callbacks.clear();
  };
  // 原因：旧页面的选择可能在导航之后返回；先拒绝旧回调，迟到结果不能授予新页面。
  guestWebContents.on(
    "did-start-navigation",
    (_event: unknown, _url: string, _inPlace: boolean, isMainFrame: boolean) => {
      if (isMainFrame && pending) settle(pending, "");
    },
  );
  guestWebContents.on("destroyed", () => {
    if (pending) settle(pending, "");
  });
  guestWebContents.on(
    "select-bluetooth-device",
    (event: unknown, devices: unknown, callback: (deviceId: string) => void) => {
      (event as { preventDefault?: () => void }).preventDefault?.();
      const url = guestWebContents.getURL();
      const origin = originFromUrl(url);
      if (
        !options.devicePicker ||
        origin === "unknown" ||
        guestWebContents.isDestroyed?.() ||
        getEmbeddedBrowserSitePermission(origin, "bluetooth") === "deny"
      ) {
        callback("");
        return;
      }
      const deviceOptions = readDeviceOptions(devices);
      if (pending && (pending.url !== url || pending.origin !== origin)) settle(pending, "");
      if (pending) {
        pending.callbacks.add(callback);
        pending.devices = deviceOptions;
        pending.picker.updateDevices(deviceOptions);
        return;
      }
      try {
        const picker = options.devicePicker({
          origin,
          permission: "select-bluetooth-device",
          devices: deviceOptions,
          ...(options.hostWebContentsId !== undefined
            ? { hostWebContentsId: options.hostWebContentsId }
            : {}),
          guestWebContentsId: guestWebContents.id,
        });
        const request: Pending = {
          picker,
          origin,
          url,
          devices: deviceOptions,
          revision: getEmbeddedBrowserPermissionRevision(origin, "bluetooth"),
          callbacks: new Set([callback]),
          settled: false,
        };
        pending = request;
        void picker.result.then(
          (picked) => {
            const current =
              !request.settled &&
              !guestWebContents.isDestroyed?.() &&
              guestWebContents.getURL() === request.url &&
              getEmbeddedBrowserPermissionRevision(origin, "bluetooth") === request.revision &&
              getEmbeddedBrowserSitePermission(origin, "bluetooth") !== "deny";
            const selected =
              current &&
              picked &&
              request.devices.some((device) => device.deviceId === picked.deviceId)
                ? picked.deviceId
                : "";
            log(`${LOG_TAG} 蓝牙设备选择已结算`, {
              permission: "select-bluetooth-device",
              decision: selected ? "granted" : "denied",
            });
            settle(request, selected);
          },
          () => {
            log("蓝牙设备选择失败");
            settle(request, "");
          },
        );
      } catch {
        log("蓝牙设备选择器无法打开");
        callback("");
      }
    },
  );
}
