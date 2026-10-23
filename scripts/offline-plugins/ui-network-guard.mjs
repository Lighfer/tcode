import net from "node:net";

/**
 * 编辑器原服务包含图标、字体和素材的公网客户端。离线版在加载服务之前限制连接，
 * 保留编辑器自身的回环通信和内网 IP，不让显式素材工具或 HTTP 重定向意外发出公网请求。
 * 这是该分发包的运行规则；插件页面仍由桌面已有的沙箱和 CSP 管理。
 */
export function isOfflinePluginHost(host) {
  let value = String(host)
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (value === "localhost" || value === "::1") return true;
  if (value.startsWith("::ffff:")) value = value.slice(7);
  if (net.isIP(value) === 4) {
    const [a, b] = value.split(".").map(Number);
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return net.isIP(value) === 6 && (value.startsWith("fc") || value.startsWith("fd"));
}

function blocked() {
  return Object.assign(
    new Error("当前插件为离线版，不能访问公网素材、图标或在线字体，请使用本地资源。"),
    { code: "TCODE_PLUGIN_OFFLINE" },
  );
}

const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  // Node 内部可能传入已归一化的参数数组；命名管道没有端口，继续原有的本机通信。
  const normalized = Array.isArray(args[0]) ? args[0] : args;
  const options = typeof normalized[0] === "object" ? normalized[0] : undefined;
  const port = options?.port ?? (typeof normalized[0] === "number" ? normalized[0] : undefined);
  const host = options?.host ?? (typeof normalized[1] === "string" ? normalized[1] : "localhost");
  if (port !== undefined && !isOfflinePluginHost(host)) {
    queueMicrotask(() => this.destroy(blocked()));
    return this;
  }
  return originalConnect.apply(this, args);
};

const originalFetch = globalThis.fetch;
globalThis.fetch = function (input, options) {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (!isOfflinePluginHost(url.hostname)) return Promise.reject(blocked());
  return originalFetch(input, options);
};
