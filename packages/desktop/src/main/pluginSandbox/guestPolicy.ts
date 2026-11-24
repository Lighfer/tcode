import { InternalChannels, PluginSandboxChannels } from "@tcode/shared";
import { buildMcpAppsIframeAllow } from "@tcode/shared/mcp-apps";
import type { WebContents, WebPreferences } from "electron";
import type { PluginSandboxRegistryPort } from "./contract.js";
import { PLUGIN_SANDBOX_SCHEME, buildPluginSandboxPluginOrigin } from "./contract.js";
import { parsePluginSandboxUrl } from "./protocol.js";

/** will-attach-webview 时 `params.src` 是否指向插件沙箱 shell。 */
export function isPluginSandboxSrc(src: string | undefined): boolean {
  return typeof src === "string" && src.startsWith(`${PLUGIN_SANDBOX_SCHEME}://`);
}

export type PluginSandboxGuestDecision =
  | { ok: true; sandboxId: string }
  | {
      ok: false;
      reason: "not-shell-url" | "unknown-sandbox" | "partition-mismatch" | "owner-mismatch";
    };

/**
 * 沙箱 guest 的 webPreferences 硬化。与内置浏览器 guest 相反：不恢复 allowpopups、
 * 不开 nodeIntegrationInSubFrames、关 webviewTag，并要求 sandboxId / partition / owner 三者匹配。
 */
export function configurePluginSandboxGuest(input: {
  webPreferences: WebPreferences;
  params: Record<string, string>;
  registry: PluginSandboxRegistryPort;
  ownerWebContentsId: number;
  preloadPath: string;
}): PluginSandboxGuestDecision {
  const target = parsePluginSandboxUrl(input.params.src ?? "");
  if (!target || target.kind !== "shell") return { ok: false, reason: "not-shell-url" };
  const record = input.registry.get(target.sandboxId);
  if (!record || input.params.src !== record.shellUrl)
    return { ok: false, reason: "unknown-sandbox" };
  if (input.params.partition !== record.partition)
    return { ok: false, reason: "partition-mismatch" };
  if (record.ownerWebContentsId !== input.ownerWebContentsId) {
    return { ok: false, reason: "owner-mismatch" };
  }

  input.webPreferences.preload = input.preloadPath;
  input.webPreferences.contextIsolation = true;
  input.webPreferences.sandbox = true;
  input.webPreferences.webSecurity = true;
  input.webPreferences.nodeIntegration = false;
  input.webPreferences.nodeIntegrationInSubFrames = false;
  input.webPreferences.webviewTag = false;
  input.webPreferences.plugins = false;
  input.webPreferences.disableDialogs = true;
  // 内网 HTTP 是已确认的能力；MCP 页面仍须经过 CSP 与逐请求允许源检查，Gen UI 保持离线。
  input.webPreferences.allowRunningInsecureContent = record.contentKind !== "gen-ui";
  delete input.params.preload;
  delete input.params.nodeintegration;
  delete input.params.nodeintegrationinsubframes;
  delete input.params.disablewebsecurity;
  delete input.params.allowpopups;
  delete input.params.webpreferences;
  return { ok: true, sandboxId: target.sandboxId };
}

export interface PluginSandboxMessageChannel {
  port1: PluginSandboxMessagePort;
  port2: PluginSandboxMessagePort;
}
export interface PluginSandboxMessagePort {
  close(): void;
}

export interface AttachPluginSandboxGuestInput {
  guest: Pick<WebContents, "on" | "once" | "setWindowOpenHandler" | "postMessage" | "isDestroyed">;
  hostWebContents: Pick<WebContents, "postMessage" | "isDestroyed">;
  registry: PluginSandboxRegistryPort;
  sandboxId: string;
  createMessageChannel: () => PluginSandboxMessageChannel;
  logger?: {
    warn: (...args: unknown[]) => void;
    info?: (...args: unknown[]) => void;
    debug?: (...args: unknown[]) => void;
  };
}

/**
 * did-attach-webview 后的 guest 策略：拒绝所有 popup，导航只允许同 sandbox origin，
 * dom-ready 后建一条 MessageChannel（上面跑原始 JSON-RPC），port1 给 guest（经 preload 转交 relay shell），
 * port2 给宿主 renderer 的 AppBridge；input-event 记用户手势（before-input-event 只覆盖键盘，鼠标点击不会触发）。
 */
export function attachPluginSandboxGuest(input: AttachPluginSandboxGuestInput): () => void {
  const record = input.registry.get(input.sandboxId);
  if (!record) {
    input.logger?.warn(`[plugin-sandbox] attach for unknown sandbox ${input.sandboxId}`);
    return () => {};
  }
  const shellOrigin = `${new URL(record.shellUrl).protocol}//${new URL(record.shellUrl).host}`;
  const pluginOrigin = buildPluginSandboxPluginOrigin(record.instance.appIdentity);
  const allowedOrigins = new Set([shellOrigin, pluginOrigin]);
  let initialized = false;
  let pluginLoaded = false;
  const openPorts: PluginSandboxMessagePort[] = [];

  // H14：挂上即 pin，guest 销毁 / 宿主 detach 时 unpin（只减一次）；活实例不会被 TTL / 容量淘汰。
  input.registry.pin(input.sandboxId);
  let pinned = true;
  const unpin = () => {
    if (!pinned) return;
    pinned = false;
    input.registry.unpin(input.sandboxId);
  };
  input.guest.once("destroyed", unpin);

  input.guest.setWindowOpenHandler(() => ({ action: "deny" }));
  input.guest.on("will-navigate", (event, url) => {
    if (!isAllowedNavigation(url, allowedOrigins)) {
      event.preventDefault();
      input.logger?.warn("插件页面导航被策略拒绝");
    }
  });
  input.guest.on("will-frame-navigate", (event) => {
    const details = event as unknown as { url?: string; isMainFrame?: boolean };
    // 已撤销的文档只能被 Main 清空；否则导航守卫会阻止 about:blank，使旧页面继续存活。
    if (
      details.url === "about:blank" &&
      details.isMainFrame &&
      !input.registry.get(record.sandboxId)
    )
      return;
    if (details.url && !isAllowedNavigation(details.url, allowedOrigins)) {
      event.preventDefault();
    }
  });
  // guest 控制台转到 main 日志：沙箱内 CSP 拒绝、脚本报错否则无处可见。
  input.guest.on("console-message", (event: unknown, ...legacy: unknown[]) => {
    const detail = event as { level?: unknown; message?: unknown } | undefined;
    const level = detail?.level ?? legacy[0];
    // 页面控制台正文可能包含用户内容或 URL 凭据，不进入应用生产日志。
    if (level === "error" || level === 3) input.logger?.warn("插件页面脚本报告错误");
    else input.logger?.debug?.("插件页面产生控制台事件");
  });
  // 任一 frame 加载失败都记 warn（含错误码与 URL）：插件页面空白时据此区分被拦截、404 与网络错误。
  input.guest.on(
    "did-fail-load",
    (
      _event,
      errorCode: number,
      _errorDescription: string,
      _validatedUrl: string,
      isMainFrame: boolean,
    ) => {
      input.logger?.warn(`插件页面加载失败：错误码 ${errorCode}，主框架 ${String(isMainFrame)}`);
    },
  );
  input.guest.on(
    "did-frame-navigate",
    (
      _event,
      url: string,
      httpResponseCode: number,
      _httpStatusText: string,
      isMainFrame: boolean,
    ) => {
      if (!isMainFrame && url.startsWith(pluginOrigin + "/")) pluginLoaded = true;
      input.logger?.info?.(
        `插件页面导航完成：状态 ${httpResponseCode}，主框架 ${String(isMainFrame)}`,
      );
    },
  );
  input.guest.on("input-event", (_event, inputEvent) => {
    if (
      inputEvent.type === "mouseDown" ||
      inputEvent.type === "keyDown" ||
      inputEvent.type === "rawKeyDown"
    ) {
      input.registry.markUserGesture(input.sandboxId);
    }
  });
  // 插件自身重载必须撤销旧授权；文档内部的预览frame不拥有实例，不能因其导航释放整个页面。
  input.guest.on("did-start-navigation", (event) => {
    if (
      !event.isSameDocument &&
      ((initialized && event.isMainFrame) ||
        (pluginLoaded && !event.isMainFrame && isPluginFrameNavigation(event)))
    ) {
      input.registry.dispose(record.sandboxId, record.initId);
    }
  });
  input.guest.once("dom-ready", () => {
    const current = input.registry.get(input.sandboxId);
    if (!current || input.guest.isDestroyed() || input.hostWebContents.isDestroyed()) return;
    initialized = true;
    const channel = input.createMessageChannel();
    openPorts.push(channel.port1, channel.port2);
    const payload = { sandboxId: current.sandboxId, initId: current.initId };
    // 先给宿主 renderer 再给 guest：renderer 先登记 initId，shell 的 init 到达时不会因宿主未就绪而丢。
    input.hostWebContents.postMessage(InternalChannels.PluginSandboxPorts, payload, [
      channel.port2,
    ] as never);
    // 资源声明的权限 → 插件 iframe 的 `allow`（shell 据此把 Permissions Policy 委托给跨源 iframe）。
    input.guest.postMessage(
      PluginSandboxChannels.Init,
      {
        ...payload,
        allow: [
          buildMcpAppsIframeAllow(current.permissions),
          ...(current.contentKind !== "gen-ui" ? ["local-network", "loopback-network"] : []),
        ]
          .filter(Boolean)
          .join("; "),
      },
      [channel.port1] as never,
    );
  });

  return () => {
    unpin();
    for (const port of openPorts) port.close();
    openPorts.length = 0;
  };
}

/** shell直接子frame是插件文档；更深的frame属于内部预览，缺层级时按重载处理。 */
export function isPluginFrameNavigation(event: {
  frame?: { parent: { parent: unknown } | null } | null;
}): boolean {
  const parent = event.frame?.parent;
  return !parent || parent.parent === null;
}

function isAllowedNavigation(url: string, allowedOrigins: Set<string>): boolean {
  try {
    const parsed = new URL(url);
    return allowedOrigins.has(`${parsed.protocol}//${parsed.host}`);
  } catch {
    return false;
  }
}

/**
 * 停止已挂载的沙箱 guest：先完成 `about:blank` 导航再关闭实例，确保页面存储写入在销毁前中止。
 */
export function stopPluginSandboxGuest(
  guest: WebContents,
  stopping: WeakMap<WebContents, Promise<void>>,
): Promise<void> {
  if (guest.isDestroyed()) return Promise.resolve();
  const existing = stopping.get(guest);
  if (existing) return existing;
  // Electron 41 的 attached guest.close 只销毁包装对象，iframe 仍可写存储。
  // 先完成原生空白页导航，真正移除旧文档；不用 destroyed 或延时猜测页面已经停止。
  const stopped = Promise.resolve().then(async () => {
    if (guest.isDestroyed()) return;
    const allowUnload = (event: { preventDefault(): void }) => event.preventDefault();
    guest.on("will-prevent-unload", allowUnload);
    try {
      await guest.loadURL("about:blank");
    } catch (error) {
      // Renderer 移除 webview / owner 关闭时会中止导航，此时实际文档已释放。
      if (!guest.isDestroyed()) throw error;
    } finally {
      guest.removeListener("will-prevent-unload", allowUnload);
    }
    if (guest.isDestroyed()) return;
    const destroyed = new Promise<void>((resolve) => guest.once("destroyed", resolve));
    guest.close({ waitForBeforeUnload: false });
    await destroyed;
  });
  stopping.set(guest, stopped);
  return stopped;
}
