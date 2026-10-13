import { randomUUID } from "node:crypto";
import { desktopCapturer, ipcMain, webContents } from "electron";
import {
  PlatformChannels,
  type EmbeddedBrowserPermissionDeviceOption,
  type EmbeddedBrowserPermissionResolveRequest,
} from "@tcode/shared";
import type {
  EmbeddedBrowserPermissionLogger,
  EmbeddedBrowserPermissionPromptAction,
  EmbeddedBrowserPermissionPromptRequest,
} from "./embeddedBrowserPermissionPolicy.js";

/**
 * 内置浏览器权限弹窗的 main ↔ renderer 桥：
 * - promptPermission / devicePicker / onDisplayMediaRequest 把策略模块的决策点
 *   转成 EmbeddedBrowserPermissionPrompt 事件推送到 guest 宿主窗口；
 * - renderer 的用户决策经 EmbeddedBrowserPermissionResolve 回传；
 * - 20s 无响应按 dismiss/cancel 结算（面板不可见或 agent 后台场景自然拒绝）。
 */
export interface EmbeddedBrowserPermissionUiBridge {
  promptPermission(
    request: EmbeddedBrowserPermissionPromptRequest,
  ): Promise<EmbeddedBrowserPermissionPromptAction>;
  devicePicker(input: {
    origin: string;
    permission: string;
    devices: EmbeddedBrowserPermissionDeviceOption[];
    hostWebContentsId?: number;
    guestWebContentsId?: number;
  }): {
    result: Promise<{ deviceId: string } | null>;
    updateDevices(devices: EmbeddedBrowserPermissionDeviceOption[]): void;
  };
  onDisplayMediaRequest(
    input: {
      origin: string;
      hostWebContentsId: number;
      guestWebContentsId: number;
      isCurrent: () => boolean;
    },
    callback: (result: unknown) => void,
  ): void;
  registerResolveListener(): void;
  onPermissionSaveFailed(request: EmbeddedBrowserPermissionPromptRequest): void;
}

const ALLOWED_ACTIONS = new Set([
  "allow-always",
  "allow-session",
  "block-always",
  "dismiss",
  "cancel",
]);

/**
 * 模块级桥持有者（getPluginSandboxHost 同款模式）：index.ts 启动时装配，
 * desktopWindowChrome 等窗口层直接取用，避免多层 options 透传。
 */
let activeBridge: EmbeddedBrowserPermissionUiBridge | null = null;

export function setActiveEmbeddedBrowserPermissionUiBridge(
  bridge: EmbeddedBrowserPermissionUiBridge | null,
): void {
  activeBridge = bridge;
}

/** 蓝牙设备选择守卫用的设备选择器；桥未装配时返回 undefined（守卫回退为取消请求）。 */
export function getEmbeddedBrowserDevicePicker():
  | EmbeddedBrowserPermissionUiBridge["devicePicker"]
  | undefined {
  return activeBridge?.devicePicker.bind(activeBridge);
}

/** IPC 载荷的运行时校验：requestId 必须是待决请求，resolution 形状必须可识别。 */
export function parseEmbeddedBrowserPermissionResolveRequest(
  payload: unknown,
): EmbeddedBrowserPermissionResolveRequest | null {
  if (!payload || typeof payload !== "object") return null;
  const candidate = payload as {
    requestId?: unknown;
    resolution?: { action?: unknown; sourceId?: unknown; deviceId?: unknown };
  };
  if (typeof candidate.requestId !== "string" || !candidate.requestId) return null;
  const action = candidate.resolution?.action;
  if (typeof action !== "string") return null;
  if (action === "share-screen") {
    if (typeof candidate.resolution?.sourceId !== "string" || !candidate.resolution.sourceId) {
      return null;
    }
    return {
      requestId: candidate.requestId,
      resolution: { action, sourceId: candidate.resolution.sourceId },
    };
  }
  if (action === "select-device") {
    if (typeof candidate.resolution?.deviceId !== "string" || !candidate.resolution.deviceId) {
      return null;
    }
    return {
      requestId: candidate.requestId,
      resolution: { action, deviceId: candidate.resolution.deviceId },
    };
  }
  if (!ALLOWED_ACTIONS.has(action)) return null;
  return { requestId: candidate.requestId, resolution: { action } as { action: "allow-always" } };
}

export function createEmbeddedBrowserPermissionUiBridge(deps: {
  logger: EmbeddedBrowserPermissionLogger;
  /** 弹窗无响应结算时长；测试注入短值。 */
  promptTimeoutMs?: number;
}): EmbeddedBrowserPermissionUiBridge {
  const { logger } = deps;
  const timeoutMs = deps.promptTimeoutMs ?? 20_000;
  const pending = new Map<string, { hostId: number; resolve: (resolution: unknown) => void }>();

  const findHost = (id: number | undefined) => (id !== undefined ? webContents.fromId(id) : null);

  const sendPrompt = (
    hostWebContentsId: number | undefined,
    event: { requestId: string; kind: "permission" | "screen-share" | "device" } & Record<
      string,
      unknown
    >,
  ): boolean => {
    const host = findHost(hostWebContentsId);
    if (!host || host.isDestroyed()) {
      logger.warn("[embedded-browser-permission] 权限提示所属窗口不可用");
      return false;
    }
    host.send(PlatformChannels.EmbeddedBrowserPermissionPrompt, event);
    return true;
  };

  /** 建一个待决请求：renderer 决策经 resolver 回来，超时按 fallback 结算。 */
  const openPendingPrompt = <T>(
    hostWebContentsId: number | undefined,
    event: { requestId: string; kind: "permission" | "screen-share" | "device" } & Record<
      string,
      unknown
    >,
    settle: (resolution: unknown) => T,
    fallbackValue: T,
  ): Promise<T> => {
    const { requestId } = event;
    return new Promise<T>((resolve) => {
      const host = findHost(hostWebContentsId);
      if (!host || host.isDestroyed()) {
        resolve(fallbackValue);
        return;
      }
      const hostId = host.id;
      const guest =
        typeof event.guestWebContentsId === "number"
          ? webContents.fromId(event.guestWebContentsId)
          : null;
      let settled = false;
      const finish = (value: T) => {
        if (settled) return;
        settled = true;
        pending.delete(requestId);
        clearTimeout(timer);
        guest?.removeListener("destroyed", cancel);
        guest?.removeListener("did-start-navigation", onNavigation);
        sendPrompt(hostId, { ...event, lifecycle: "closed" });
        resolve(value);
      };
      const cancel = () => finish(fallbackValue);
      const onNavigation = (
        _event: unknown,
        _url: string,
        isInPlace: boolean,
        isMainFrame: boolean,
      ) => {
        if (isMainFrame && !isInPlace) cancel();
      };
      const timer = setTimeout(() => {
        logger.info("[embedded-browser-permission] 权限提示超时，请求已拒绝", {
          requestId,
          source: "prompt-timeout",
        });
        finish(fallbackValue);
      }, timeoutMs);
      pending.set(requestId, { hostId, resolve: (resolution) => finish(settle(resolution)) });
      guest?.once("destroyed", cancel);
      guest?.on("did-start-navigation", onNavigation);
      if (!sendPrompt(hostId, event)) finish(fallbackValue);
    });
  };

  return {
    onPermissionSaveFailed(request) {
      sendPrompt(request.hostWebContentsId, {
        requestId: randomUUID(),
        kind: "permission",
        ...request,
        lifecycle: "save-failed",
      });
    },
    promptPermission(request) {
      return openPendingPrompt(
        request.hostWebContentsId,
        {
          requestId: randomUUID(),
          kind: "permission",
          origin: request.origin,
          permission: request.permission,
          ...(request.mediaTypes ? { mediaTypes: [...request.mediaTypes] } : {}),
          ...(request.guestWebContentsId !== undefined
            ? { guestWebContentsId: request.guestWebContentsId }
            : {}),
        },
        (resolution) => {
          const action = (resolution as { action?: string })?.action;
          return (["allow-always", "allow-session", "block-always", "dismiss"] as const).includes(
            action as never,
          )
            ? (action as EmbeddedBrowserPermissionPromptAction)
            : "dismiss";
        },
        "dismiss" as const,
      );
    },

    devicePicker(input) {
      // requestId 显式生成并保留在闭包：设备发现过程中 select-* 会连续 fire，
      // 同 requestId 的后续推送被 renderer 当作列表热更新而不是新弹窗。
      const requestId = randomUUID();
      const result = openPendingPrompt(
        input.hostWebContentsId,
        {
          requestId,
          kind: "device",
          origin: input.origin,
          permission: input.permission,
          devices: input.devices,
          ...(input.guestWebContentsId !== undefined
            ? { guestWebContentsId: input.guestWebContentsId }
            : {}),
        },
        (resolution) => {
          const candidate = resolution as { action?: string; deviceId?: string };
          return candidate?.action === "select-device" && candidate.deviceId
            ? { deviceId: candidate.deviceId }
            : null;
        },
        null,
      );
      return {
        result,
        updateDevices: (devices) => {
          if (!pending.has(requestId)) return;
          sendPrompt(input.hostWebContentsId, {
            requestId,
            kind: "device",
            origin: input.origin,
            permission: input.permission,
            devices,
            ...(input.guestWebContentsId !== undefined
              ? { guestWebContentsId: input.guestWebContentsId }
              : {}),
          });
        },
      };
    },

    onDisplayMediaRequest(input, callback) {
      let finished = false;
      const complete = (result: unknown) => {
        if (finished) return;
        finished = true;
        invokeDisplayMediaCallback(callback, input.isCurrent() ? result : {});
      };
      void desktopCapturer
        .getSources({ types: ["screen", "window"], thumbnailSize: { width: 320, height: 180 } })
        .then(async (sources) => {
          if (!input.isCurrent()) {
            complete({});
            return;
          }
          const picked = await openPendingPrompt(
            input.hostWebContentsId,
            {
              requestId: randomUUID(),
              kind: "screen-share",
              origin: input.origin,
              guestWebContentsId: input.guestWebContentsId,
              screens: sources.map((source) => ({
                sourceId: source.id,
                name: source.name,
                // source.id 形如 "screen:0:0" / "window:12345:0"，据此在 UI 分组展示。
                kind: source.id.startsWith("screen:") ? ("screen" as const) : ("window" as const),
                thumbnailDataUrl: `data:image/jpeg;base64,${source.thumbnail.toJPEG(60).toString("base64")}`,
              })),
            },
            (resolution) => {
              const candidate = resolution as { action?: string; sourceId?: string };
              return candidate?.action === "share-screen" ? (candidate.sourceId ?? null) : null;
            },
            null,
          );
          const source = picked ? sources.find((candidate) => candidate.id === picked) : undefined;
          complete(source ? { video: source } : {});
        })
        .catch(() => {
          logger.warn("[embedded-browser-permission] 无法读取屏幕共享来源");
          complete({});
        });
    },

    registerResolveListener() {
      ipcMain.on(PlatformChannels.EmbeddedBrowserPermissionResolve, (event, payload: unknown) => {
        const parsed = parseEmbeddedBrowserPermissionResolveRequest(payload);
        const resolver = parsed ? pending.get(parsed.requestId) : undefined;
        if (!parsed || !resolver) {
          logger.warn("[embedded-browser-permission] 已忽略格式错误或未知的权限决定");
          return;
        }
        if (event.sender.id !== resolver.hostId) {
          logger.warn("[embedded-browser-permission] 权限决定来自其他窗口，已忽略");
          return;
        }
        resolver.resolve(parsed.resolution);
      });
    },
  };
}

/**
 * Electron 41 在「页面请求了 video 但回调未提供流」时会从 callback 内部同步抛
 * TypeError（用户取消共享的正常路径）；直接在 promise 链里调用会被外层 catch 误记为
 * 源获取失败并二次回调。此处隔离后不再向外传播。
 */
function invokeDisplayMediaCallback(callback: (result: unknown) => void, result: unknown): void {
  try {
    callback(result);
  } catch {
    // 页面侧已按取消/拒绝路径收尾，无需处理。
  }
}
