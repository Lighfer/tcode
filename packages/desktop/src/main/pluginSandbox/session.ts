import { webContents, type Session } from "electron";
import type { AppSettings } from "@tcode/shared";
import {
  hasPluginPageNetworkSources,
  isPluginPageRequestAllowed,
  resolvePluginPageNetworkPolicy,
  type PluginPageNetworkPolicy,
} from "@tcode/shared/mcp-apps";
import { applyDesktopSessionNetworkPolicy } from "../desktopNetworkPolicy.js";
import type { PluginSandboxRegistryPort } from "./contract.js";
import type { PluginSandboxPermissionGate } from "./permissionGate.js";
import { createGenUiVendorResources, resolveGenUiVendorRedirect } from "./genUiVendor.js";
import {
  createPluginSandboxProtocolHandler,
  installPluginSandboxProtocol,
  parsePluginSandboxUrl,
  type PluginSandboxAssetSource,
  type PluginSandboxInitialTheme,
} from "./protocol.js";

const preparedSessions = new WeakSet<Session>();

/**
 * 每个可信 App 身份一个持久 partition（多个沙箱共享）。首次使用时把 partition session 锁死：
 * 装 protocol handler、权限交给闸门（未声明一律拒绝）、阻止下载、代理 direct。
 * desktopNetworkPolicy 覆盖 defaultSession、auto-updater 与 embedded-browser partition，沙箱 session 必须自己设。
 */
export function preparePluginSandboxSession(input: {
  session: Session;
  registry: PluginSandboxRegistryPort;
  assets: PluginSandboxAssetSource;
  /** 缺省（单测 / 未装闸门）时拒绝全部权限。 */
  permissions?: PluginSandboxPermissionGate;
  /** 透传给 protocol handler：下发插件文档时预置的应用主题。 */
  resolveInitialTheme?: () => PluginSandboxInitialTheme;
  logger?: { warn: (...args: unknown[]) => void; info?: (...args: unknown[]) => void };
  readSettings?: () => Promise<AppSettings>;
  readNetworkPolicy?: () => PluginPageNetworkPolicy;
  isNetworkSuspended?: () => boolean;
}): void {
  const { session } = input;
  if (preparedSessions.has(session)) return;
  preparedSessions.add(session);
  const vendorResources = createGenUiVendorResources(input.assets.aliasDir);
  let networkKey: string | undefined;
  let networkQueue: Promise<void> = Promise.resolve();
  const settingsNetworkKey = (settings: AppSettings) =>
    JSON.stringify([settings.httpProxy, settings.httpProxyNoProxy, settings.httpProxyCaCertPath]);
  const configureNetwork = (settings: AppSettings) => {
    const key = settingsNetworkKey(settings);
    const current = networkQueue
      .catch(() => undefined)
      .then(async () => {
        if (networkKey === key) return;
        await applyDesktopSessionNetworkPolicy(session, settings, {
          info: (...args) => input.logger?.info?.(...args),
          warn: (...args) => input.logger?.warn(...args),
        });
        networkKey = key;
      });
    networkQueue = current;
    return current;
  };
  installPluginSandboxProtocol(
    session.protocol,
    createPluginSandboxProtocolHandler({
      registry: input.registry,
      assets: input.assets,
      vendorResources,
      ...(input.resolveInitialTheme ? { resolveInitialTheme: input.resolveInitialTheme } : {}),
      ...(input.logger ? { logger: input.logger } : {}),
    }),
  );
  // 稳定 origin 不能授予跨实例资源访问；以 Electron 提供的实际 guest 与路径登记交叉验证。
  session.webRequest.onBeforeRequest(
    { urls: ["tcode-sandbox://*/*", "http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
    (details, callback) => {
      const target = parsePluginSandboxUrl(details.url);
      const guest =
        details.webContentsId === undefined ? undefined : webContents.fromId(details.webContentsId);
      const shell = guest && parsePluginSandboxUrl(guest.getURL());
      const url = new URL(details.url);
      if (["http:", "https:", "ws:", "wss:"].includes(url.protocol)) {
        const record = shell?.kind === "shell" ? input.registry.get(shell.sandboxId) : null;
        const guestUrl = guest?.getURL();
        const isCurrent = () =>
          record &&
          guest &&
          !guest.isDestroyed() &&
          guest.getURL() === guestUrl &&
          input.registry.get(record.sandboxId) === record;
        // 修复依据：未找到实际沙箱归属时不能沿用 Chromium 默认出口，关闭开关也不能回退 CDN。
        void (async () => {
          if (!isCurrent() || !record) return { cancel: true };
          if (record.contentKind === "gen-ui") {
            const redirectURL =
              details.resourceType === "script"
                ? await resolveGenUiVendorRedirect(details.url, record, vendorResources)
                : undefined;
            return redirectURL && isCurrent() ? { redirectURL } : { cancel: true };
          }
          if (input.isNetworkSuspended?.()) return { cancel: true };
          const settings = await input.readSettings?.();
          if (
            !settings ||
            !isPluginPageRequestAllowed(details.url, resolvePluginPageNetworkPolicy(settings))
          )
            return { cancel: true };
          await configureNetwork(settings);
          const latest = await input.readSettings?.();
          return {
            cancel:
              !latest ||
              !isCurrent() ||
              Boolean(input.isNetworkSuspended?.()) ||
              // 设置等待期间可能再次变更代理，旧配置下的请求必须拒绝，下一次请求重配。
              settingsNetworkKey(latest) !== settingsNetworkKey(settings) ||
              !isPluginPageRequestAllowed(details.url, resolvePluginPageNetworkPolicy(latest)),
          };
        })().then(callback, () => {
          input.logger?.warn("插件页面网络请求被拒绝：设置、代理或随包资源不可用");
          callback({ cancel: true });
        });
        return;
      }
      // shell 的打包 / dev 绝对资源 URL 重定向到同一 guest 的实例路径，顶层站点保持稳定。
      if (!target && shell?.kind === "shell") {
        const record = input.registry.get(shell.sandboxId);
        if (record && url.hostname === `shell-${record.instance.appIdentity}`) {
          callback({
            redirectURL: `${url.protocol}//${url.host}/instance/${record.sandboxId}${url.pathname}${url.search}`,
          });
          return;
        }
      }
      if (target?.kind === "shell") {
        const record = input.registry.get(target.sandboxId);
        // 首次主文档已由 will-attach 绑定；后续资源必须仍属于这个实际 guest。
        const initial =
          details.resourceType === "mainFrame" && (!shell || shell.sandboxId === target.sandboxId);
        callback({
          cancel:
            !record ||
            url.hostname !== `shell-${record.instance.appIdentity}` ||
            (!initial && shell?.sandboxId !== target.sandboxId),
        });
        return;
      }
      const record = target && input.registry.get(target.sandboxId);
      callback({
        cancel:
          !record ||
          !shell ||
          shell.kind !== "shell" ||
          shell.sandboxId !== record.sandboxId ||
          url.hostname !== `plugin-${record.instance.appIdentity}`,
      });
    },
  );
  const gate = input.permissions;
  const networkPermissions = new Set(["local-network", "loopback-network", "local-network-access"]);
  const networkRequestOwner = (
    guest: Electron.WebContents | null,
    requestingUrl: string | undefined,
  ) => {
    if (!guest || guest.isDestroyed() || !requestingUrl || input.isNetworkSuspended?.())
      return null;
    const shell = parsePluginSandboxUrl(guest.getURL());
    const record = shell?.kind === "shell" ? input.registry.get(shell.sandboxId) : null;
    if (!record || record.contentKind === "gen-ui") return null;
    let origin: string;
    try {
      const url = new URL(requestingUrl);
      origin = `${url.protocol}//${url.host}`;
    } catch {
      return null;
    }
    if (origin !== `tcode-sandbox://plugin-${record.instance.appIdentity}`) return null;
    const frame = guest.mainFrame.frames.find((child) => {
      const target = parsePluginSandboxUrl(child.url);
      return (
        target?.kind === "plugin" &&
        target.sandboxId === record.sandboxId &&
        `${new URL(child.url).protocol}//${new URL(child.url).host}` === origin
      );
    });
    if (!frame || frame.detached) return null;
    const guestUrl = guest.getURL();
    const frameUrl = frame.url;
    return {
      record,
      isCurrent: () =>
        !guest.isDestroyed() &&
        guest.getURL() === guestUrl &&
        !frame.detached &&
        frame.url === frameUrl &&
        guest.mainFrame.frames.includes(frame) &&
        input.registry.get(record.sandboxId) === record &&
        !input.isNetworkSuspended?.(),
    };
  };
  session.setPermissionRequestHandler((guest, permission, callback, details) => {
    if (networkPermissions.has(permission)) {
      const owner = networkRequestOwner(guest, details.requestingUrl);
      if (!owner) {
        callback(false);
        return;
      }
      // 读取口同步抛错、Promise 拒绝和 iframe 导航均按拒绝收束，回调只结算一次。
      void Promise.resolve()
        .then(() => input.readSettings?.())
        .then(
          (settings) =>
            callback(
              Boolean(
                settings &&
                owner.isCurrent() &&
                hasPluginPageNetworkSources(
                  owner.record.declaredCsp,
                  resolvePluginPageNetworkPolicy(settings),
                ),
              ),
            ),
          () => callback(false),
        );
      return;
    }
    if (!gate) {
      input.logger?.warn(`[plugin-sandbox] permission blocked: ${permission}`);
      callback(false);
      return;
    }
    const guestUrl = guest.getURL();
    const frame = guest.mainFrame.frames.find((child) => child.url === details.requestingUrl);
    const mediaTypes = (details as { mediaTypes?: string[] }).mediaTypes;
    void gate
      .request({
        permission,
        guestUrl,
        isCurrent: () =>
          !guest.isDestroyed() &&
          guest.getURL() === guestUrl &&
          Boolean(frame && !frame.detached && guest.mainFrame.frames.includes(frame)),
        requestingUrl: details.requestingUrl,
        ...(mediaTypes ? { mediaTypes } : {}),
      })
      .then(callback, (error: unknown) => {
        input.logger?.warn(`[plugin-sandbox] permission request failed: ${String(error)}`);
        callback(false);
      });
  });
  session.setPermissionCheckHandler((guest, permission, requestingOrigin, details) => {
    if (networkPermissions.has(permission)) {
      const owner = networkRequestOwner(guest, details.requestingUrl ?? requestingOrigin);
      const policy = input.readNetworkPolicy?.();
      return Boolean(
        owner?.isCurrent() &&
        policy &&
        hasPluginPageNetworkSources(owner.record.declaredCsp, policy),
      );
    }
    if (!gate) return false;
    const mediaType = (details as { mediaType?: string }).mediaType;
    return gate.check({
      guestUrl: guest?.getURL(),
      permission,
      requestingOrigin,
      ...(mediaType ? { mediaType } : {}),
    });
  });
  session.on("will-download", (event) => {
    event.preventDefault();
    input.logger?.warn("[plugin-sandbox] download blocked");
  });
}
