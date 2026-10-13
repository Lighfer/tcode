import type { Session, Streams, WebContents, WebFrameMain } from "electron";
import type { EmbeddedBrowserPermissionDeviceOption } from "@tcode/shared";
import { readDeviceOptions } from "./embeddedBrowserDeviceOptions.js";
import {
  getEmbeddedBrowserSitePermission,
  getEmbeddedBrowserPermissionRevision,
  grantEmbeddedBrowserRunPermission,
  hasEmbeddedBrowserRunPermission,
  initEmbeddedBrowserSitePermissions,
  writeEmbeddedBrowserSitePermission,
} from "./embeddedBrowserSitePermissions.js";

/**
 * 内置浏览器 partition 的权限闸门（CNVD「内置浏览器未授权访问」修复，spec 见
 * docs/browser-use/2026-10-08-embedded-browser-permission-governance-spec.md）。
 *
 * Electron 未设置 permission handler 的 session 会自动批准所有权限请求，恶意页面可静默
 * 拿到摄像头/麦克风/剪贴板/地理位置；设备类 API 未监听 select-* 事件时还会静默授权
 * 第一个匹配设备。本模块对该 partition 注册默认拒绝的 request/check/device/displayMedia
 * handler：无害权限白名单放行，敏感权限经产品级弹窗由用户决策，其余 fail-closed。
 *
 * 分步实施：prompt 未注入时敏感权限一律拒绝（安全闭环先行）；弹窗层接入后按用户选择
 * 经同一权限所有者写入运行期许可或持久记录，设置页重置同时撤销两者。
 */

export const EMBEDDED_BROWSER_SILENT_ALLOW_PERMISSIONS: ReadonlySet<string> = new Set([
  // 写剪贴板对应网页「复制」按钮、fullscreen/pointerLock 对应视频全屏与交互、
  // mediaKeySystem 对应 DRM 视频播放：拒绝会造成大面积功能性故障，且不泄露用户数据。
  "clipboard-sanitized-write",
  "fullscreen",
  "pointerLock",
  "mediaKeySystem",
]);

const PROMPT_PERMISSIONS: ReadonlySet<string> = new Set([
  "media",
  "clipboard-read",
  "geolocation",
  "notifications",
  "midi",
  "midiSysex",
  "idle-detection",
  "speaker-selection",
  "window-management",
  "storage-access",
  "top-level-storage-access",
  "keyboardLock",
  "fileSystem",
]);

/** check handler 枚举里的设备类权限：放行到 select-* chooser（见 check handler 注释）。 */
const DEVICE_CHECK_PERMISSIONS: ReadonlySet<string> = new Set(["usb", "hid", "serial"]);

export type EmbeddedBrowserPermissionPromptAction =
  | "allow-always"
  | "allow-session"
  | "block-always"
  | "dismiss";

export interface EmbeddedBrowserPermissionPromptRequest {
  origin: string;
  permission: string;
  mediaTypes?: readonly string[];
  /** 触发请求的 guest 的宿主 renderer webContents id，弹窗据此路由到正确窗口。 */
  hostWebContentsId?: number;
  /** 发起请求的 guest 自身 webContents id，renderer 据此只在归属 tab 渲染。 */
  guestWebContentsId?: number;
}

export interface EmbeddedBrowserSitePermissionRecord {
  [origin: string]: { [permission: string]: "allow" | "deny" };
}

export interface EmbeddedBrowserSitePermissionStore {
  load(): Promise<EmbeddedBrowserSitePermissionRecord>;
  persist(record: EmbeddedBrowserSitePermissionRecord): Promise<void>;
}

export interface EmbeddedBrowserPermissionLogger {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
}

export type EmbeddedBrowserPermissionSession = Session;

export interface EmbeddedBrowserDevicePickerSession {
  result: Promise<{ deviceId: string } | null>;
  updateDevices(devices: EmbeddedBrowserPermissionDeviceOption[]): void;
}

export interface EmbeddedBrowserPermissionPolicyOptions {
  logger: EmbeddedBrowserPermissionLogger;
  /** 弹窗层（Step 2）注入；缺省时敏感权限一律拒绝。 */
  prompt?: (
    request: EmbeddedBrowserPermissionPromptRequest,
  ) => Promise<EmbeddedBrowserPermissionPromptAction>;
  /** 持久站点同意记录（Step 2/3）；缺省时决策只依赖内存。 */
  store?: EmbeddedBrowserSitePermissionStore;
  onPermissionSaveFailed?: (request: EmbeddedBrowserPermissionPromptRequest) => void;
  /** Electron 的 frame → guest 查询由装配层注入，避免把弹窗路由到当前聚焦的其他窗口。 */
  resolveFrameWebContents?: (frame: WebFrameMain) => WebContents | undefined;
  /**
   * 设备选择器（Step 2）注入；返回 session 句柄：result 结算选中的 deviceId
   * （null 取消），updateDevices 在选择器打开期间热更新设备列表（蓝牙扫描 /
   * USB 枚举会连续 fire select-*，同一权限只开一个选择器）。
   * 缺省时 select-* 一律取消（阻断 Electron 静默授权第一个设备的默认行为）。
   */
  devicePicker?: (input: {
    origin: string;
    permission: string;
    devices: EmbeddedBrowserPermissionDeviceOption[];
    hostWebContentsId?: number;
    guestWebContentsId?: number;
  }) => EmbeddedBrowserDevicePickerSession;
  /**
   * 屏幕共享源选择（Step 2）注入；源列表与 callback 语义需要 desktopCapturer
   * 上下文，整体转发给 bridge，policy 只保留日志与默认拒绝。
   */
  onDisplayMediaRequest?: (
    input: {
      origin: string;
      hostWebContentsId: number;
      guestWebContentsId: number;
      isCurrent: () => boolean;
    },
    callback: (result: unknown) => void,
  ) => void;
}

export const EMBEDDED_BROWSER_PERMISSION_LOG_TAG = "[embedded-browser-permission]";
const LOG_TAG = EMBEDDED_BROWSER_PERMISSION_LOG_TAG;
const UNKNOWN_ORIGIN = "unknown";

export function originFromUrl(url: string | undefined): string {
  try {
    const origin = new URL(url ?? "").origin;
    return origin === "null" ? UNKNOWN_ORIGIN : origin;
  } catch {
    return UNKNOWN_ORIGIN;
  }
}

export async function applyEmbeddedBrowserPermissionPolicy(
  targetSession: EmbeddedBrowserPermissionSession,
  options: EmbeddedBrowserPermissionPolicyOptions,
): Promise<void> {
  const { logger } = options;

  // 站点同意记录常驻内存（check handler 需同步读取），由独立管理器负责加载与落盘，
  // 设置页「网站权限」与「清除浏览器数据」也经同一管理器，保证决策口径一致。
  await initEmbeddedBrowserSitePermissions({
    ...(options.store ? { store: options.store } : {}),
    logger,
  });

  const inflight = new Map<string, Promise<boolean>>();

  const logDecision = (
    decision: "granted" | "denied",
    meta: Record<string, unknown>,
    warn = false,
  ): void => {
    // 站点和页面地址只用于权限判断与弹窗，生产诊断沿白名单记录，避免保存内网地址。
    const { permission, source, action } = meta;
    const diagnostic = { permission, source, ...(action ? { action } : {}) };
    const message = `${LOG_TAG} 浏览器权限${decision === "granted" ? "已允许" : "已拒绝"}`;
    if (warn) logger.warn(message, diagnostic);
    else logger.info(message, diagnostic);
  };

  targetSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    // details 是 Electron 的四类 PermissionRequest 联合（media 带 mediaTypes、fileSystem
    // 带 filePaths 等），此处按需断言读取，不做结构假设。
    const requestingUrl = (details as { requestingUrl?: string }).requestingUrl;
    const mediaTypes = (details as { mediaTypes?: string[] }).mediaTypes;
    const origin = originFromUrl(requestingUrl);
    // guest 的宿主 renderer 即弹窗应显示的窗口；非 webview 场景缺省回落到 guest 自身。
    const hostWebContentsId = webContents.hostWebContents?.id ?? webContents.id;
    const guestWebContentsId = webContents.id;
    const ownerUrl = webContents.getURL();
    const isCurrent = () => !webContents.isDestroyed() && webContents.getURL() === ownerUrl;

    if (EMBEDDED_BROWSER_SILENT_ALLOW_PERMISSIONS.has(permission)) {
      logDecision("granted", { permission, origin, source: "allowlist" });
      callback(true);
      return;
    }

    if (PROMPT_PERMISSIONS.has(permission)) {
      if (origin === UNKNOWN_ORIGIN || !isCurrent()) {
        callback(false);
        return;
      }
      const persisted = getEmbeddedBrowserSitePermission(origin, permission);
      if (persisted === "allow" || persisted === "deny") {
        logDecision(persisted === "allow" ? "granted" : "denied", {
          permission,
          origin,
          source: "site-setting",
        });
        callback(persisted === "allow");
        return;
      }
      if (hasEmbeddedBrowserRunPermission(origin, permission)) {
        logDecision("granted", { permission, origin, source: "session-allow" });
        callback(true);
        return;
      }
      if (!options.prompt) {
        logDecision("denied", { permission, origin, source: "default-deny" });
        callback(false);
        return;
      }
      // 同页面的同类请求共享弹窗；其他窗口或媒体类型保留各自的请求归属。
      const key = JSON.stringify([
        origin,
        permission,
        guestWebContentsId,
        [...(mediaTypes ?? [])].sort(),
      ]);
      let flight = inflight.get(key);
      if (!flight) {
        const request = {
          origin,
          permission,
          hostWebContentsId,
          guestWebContentsId,
          ...(mediaTypes ? { mediaTypes } : {}),
        };
        const observedRevision = getEmbeddedBrowserPermissionRevision(origin, permission);
        flight = options
          .prompt(request)
          .then(async (action) => {
            if (!isCurrent()) return false;
            // 同一个弹窗的并发请求共享保存过程，磁盘成功前不能让 check handler 放行。
            if (action === "allow-always" || action === "block-always") {
              try {
                const applied = await writeEmbeddedBrowserSitePermission(
                  origin,
                  permission,
                  action === "allow-always" ? "allow" : "deny",
                  observedRevision,
                );
                if (!applied) return false;
              } catch {
                options.onPermissionSaveFailed?.(request);
                return false;
              }
            } else if (action === "allow-session") {
              if (!(await grantEmbeddedBrowserRunPermission(origin, permission, observedRevision)))
                return false;
            }
            const granted = action === "allow-always" || action === "allow-session";
            logDecision(granted ? "granted" : "denied", {
              permission,
              origin,
              source: "user-prompt",
              action,
            });
            return granted;
          })
          .finally(() => {
            inflight.delete(key);
          });
        inflight.set(key, flight);
      }
      void flight.then(
        (granted) => callback(granted && isCurrent()),
        () => {
          logger.warn(`${LOG_TAG} 权限提示处理失败，请求已拒绝`);
          callback(false);
        },
      );
      return;
    }

    // openExternal 由内置浏览器既有开窗路由负责；未识别权限 fail-closed，防 Electron
    // 后续版本新增枚举绕过白名单。
    logDecision("denied", { permission, origin, source: "default-deny" }, true);
    callback(false);
  });

  targetSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (EMBEDDED_BROWSER_SILENT_ALLOW_PERMISSIONS.has(permission)) return true;
    // 设备类 permission check：实测返回 false 会把 requestDevice/requestPort 在
    // check 层直接拦死（零 select-* 日志、页面拿 NotAllowedError），chooser 根本
    // 不触发——select-serial-port 的文档明确 serial 权限由 check handler 管理。
    // 此处仅允许打开选择器；具体设备沿用 Electron 的默认站点和页面生命周期授权。
    if (DEVICE_CHECK_PERMISSIONS.has(permission))
      return (
        requestingOrigin !== UNKNOWN_ORIGIN &&
        getEmbeddedBrowserSitePermission(requestingOrigin, permission) !== "deny"
      );
    if (!PROMPT_PERMISSIONS.has(permission)) return false;
    const state = getEmbeddedBrowserSitePermission(requestingOrigin, permission);
    if (state !== undefined) return state === "allow";
    return hasEmbeddedBrowserRunPermission(requestingOrigin, permission);
  });

  // Electron 41 的恒定 true 会允许页面在首次选择前获取设备；null 恢复默认设备授权，
  // 由用户选择的设备及其站点、页面生命周期管理，不额外持久化设备许可。
  targetSession.setDevicePermissionHandler(null);

  targetSession.setDisplayMediaRequestHandler((request, callback) => {
    const frame = request.frame;
    const frameUrl = frame?.url;
    const origin = originFromUrl(frameUrl);
    const contents = frame ? options.resolveFrameWebContents?.(frame) : undefined;
    const isCurrent = () =>
      Boolean(
        contents && frame && !contents.isDestroyed() && !frame.detached && frame.url === frameUrl,
      );
    if (options.onDisplayMediaRequest && contents && origin !== UNKNOWN_ORIGIN && isCurrent()) {
      // 源选择需要 desktopCapturer 上下文与 Electron 专属 callback 语义，整体转发给 bridge。
      logDecision("granted", { permission: "display-capture", origin, source: "source-picker" });
      options.onDisplayMediaRequest(
        {
          origin,
          hostWebContentsId: contents.hostWebContents?.id ?? contents.id,
          guestWebContentsId: contents.id,
          isCurrent,
        },
        (result) => callback((isCurrent() ? result : {}) as Streams),
      );
      return;
    }
    logDecision("denied", { permission: "display-capture", origin, source: "default-deny" });
    callback({});
  });

  // Electron 未监听 select-* 事件时会静默授权第一个匹配设备；注册监听即阻断该路径。
  // 取消语义：hid/usb 不传参，serial 空串。设备选择器注入后按用户选择回调 deviceId。
  const cancelArgFor = (permission: string): string | undefined =>
    permission === "select-hid-device" || permission === "select-usb-device" ? undefined : "";

  // 同权限的设备选择器全局只开一个：select-* 事件会在设备发现过程中连续 fire
  // （蓝牙扫描渐进出设备、USB 枚举同理），后续 fire 只热更新列表；Chromium 语义为
  // 「callback 结算前重复 fire 同一请求」，因此后续 fire 携带的 callback 不再调用。
  const devicePickerSessions = new Map<
    string,
    {
      session: EmbeddedBrowserDevicePickerSession;
      devices: EmbeddedBrowserPermissionDeviceOption[];
      callbacks: Set<(value?: string) => void>;
    }
  >();

  const settleDeviceSelection = (
    permission: string,
    input: {
      origin: string;
      devices: EmbeddedBrowserPermissionDeviceOption[];
      hostWebContentsId?: number;
      guestWebContentsId?: number;
      frameKey: string;
      isCurrent: () => boolean;
    },
    callback: (value?: string) => void,
  ): void => {
    const cancel = cancelArgFor(permission);
    const sitePermission =
      permission === "select-usb-device"
        ? "usb"
        : permission === "select-hid-device"
          ? "hid"
          : "serial";
    if (
      !options.devicePicker ||
      input.origin === UNKNOWN_ORIGIN ||
      input.guestWebContentsId === undefined ||
      !input.isCurrent() ||
      getEmbeddedBrowserSitePermission(input.origin, sitePermission) === "deny"
    ) {
      logDecision("denied", { permission, origin: input.origin, source: "device-picker" });
      callback(cancel);
      return;
    }
    const key = JSON.stringify([
      permission,
      input.origin,
      input.guestWebContentsId,
      input.frameKey,
    ]);
    const existing = devicePickerSessions.get(key);
    if (existing) {
      // 诊断蓝牙/USB 渐进枚举：热更新时记录可见设备数（列表为空可据此定位 TCC 权限问题）
      logger.info(`${LOG_TAG} 设备列表已更新`, {
        permission,
        deviceCount: input.devices.length,
      });
      existing.devices = input.devices;
      existing.callbacks.add(callback);
      existing.session.updateDevices(input.devices);
      return;
    }
    let session: EmbeddedBrowserDevicePickerSession;
    try {
      session = options.devicePicker({ ...input, permission });
    } catch {
      logger.warn(`${LOG_TAG} 设备选择器处理失败`);
      callback(cancel);
      return;
    }
    const selection = { session, devices: input.devices, callbacks: new Set([callback]) };
    devicePickerSessions.set(key, selection);
    const settle = (value: string | undefined) => {
      devicePickerSessions.delete(key);
      for (const complete of selection.callbacks) {
        try {
          complete(value);
        } catch {
          /* 页面已销毁时 Electron 可能拒绝回调，其他待决请求仍需结算。 */
        }
      }
    };
    logger.info(`${LOG_TAG} 设备选择器已打开`, {
      permission,
      deviceCount: input.devices.length,
    });
    void session.result.then(
      (picked) => {
        if (
          !picked ||
          !input.isCurrent() ||
          getEmbeddedBrowserSitePermission(input.origin, sitePermission) === "deny" ||
          !selection.devices.some((device) => device.deviceId === picked.deviceId)
        ) {
          logDecision("denied", { permission, origin: input.origin, source: "device-picker" });
          settle(cancel);
          return;
        }
        logDecision("granted", { permission, origin: input.origin, source: "device-picker" });
        settle(picked.deviceId);
      },
      () => {
        logger.warn(`${LOG_TAG} 设备选择器处理失败`);
        settle(cancel);
      },
    );
  };

  // hid/usb: (event, details { deviceList, frame }, callback)
  const handleFramedDeviceSelection = (permission: string) => {
    return (event: unknown, details: unknown, callback: (value?: string) => void) => {
      // 必须阻止默认行为，否则 Chromium 在事件 fire 后立即以「未选择设备」取消
      // 页面请求，异步回调无法生效（对照实验：加 preventDefault 后 4s 异步选择正常）。
      (event as { preventDefault?: () => void }).preventDefault?.();
      const frame = (details as { frame?: WebFrameMain | null })?.frame;
      const frameUrl = frame?.url;
      const contents = frame ? options.resolveFrameWebContents?.(frame) : undefined;
      const deviceList = (details as { deviceList?: unknown })?.deviceList;
      settleDeviceSelection(
        permission,
        {
          origin: originFromUrl(frameUrl),
          devices: readDeviceOptions(deviceList),
          hostWebContentsId: contents?.hostWebContents?.id ?? contents?.id,
          guestWebContentsId: contents?.id,
          frameKey: frame ? `${frame.processId}:${frame.routingId}` : "",
          isCurrent: () =>
            Boolean(
              contents &&
              !contents.isDestroyed() &&
              frame &&
              !frame.detached &&
              frame.url === frameUrl,
            ),
        },
        callback,
      );
    };
  };
  targetSession.on("select-hid-device", handleFramedDeviceSelection("select-hid-device"));
  targetSession.on("select-usb-device", handleFramedDeviceSelection("select-usb-device"));

  // serial: (event, portList, webContents, callback(portId: string))；空串取消
  targetSession.on(
    "select-serial-port",
    (
      event: unknown,
      portList: unknown,
      webContents: unknown,
      callback: (portId: string) => void,
    ) => {
      // 同 hid/usb：阻止默认取消，等待用户选择。
      (event as { preventDefault?: () => void }).preventDefault?.();
      const contents = webContents as WebContents | null;
      const hostWebContentsId = contents?.hostWebContents?.id ?? contents?.id;
      const contentsUrl = contents?.getURL();
      settleDeviceSelection(
        "select-serial-port",
        {
          origin: originFromUrl(contents?.getURL?.()),
          devices: readDeviceOptions(portList),
          ...(hostWebContentsId !== undefined ? { hostWebContentsId } : {}),
          guestWebContentsId: contents?.id,
          frameKey: "main",
          isCurrent: () =>
            Boolean(contents && !contents.isDestroyed() && contents.getURL() === contentsUrl),
        },
        (value) => callback(value ?? ""),
      );
    },
  );
}
/* oxlint-disable eslint(max-lines) -- 许可写入队列、撤销代次和运行期记录归同一所有者，保留完整的原子决策与失败回退边界。 */
