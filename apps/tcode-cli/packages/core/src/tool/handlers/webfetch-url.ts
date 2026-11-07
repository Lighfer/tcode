import {
  getIpAddressVersion,
  getPublicEgressIpBlockReason,
  normalizeIpAddressLiteral,
} from "@tcode/contracts";
import { MAX_WEBFETCH_URL_CHARS } from "./webfetch-constants.js";
import {
  isWebFetchIpLiteral,
  isWebFetchPrivateNetworkTarget,
  type WebFetchEgressOptions,
} from "./webfetch-egress-guard.js";
import { webFetchError } from "./webfetch-errors.js";

export function normalizeWebFetchUrl(value: string, options: WebFetchEgressOptions = {}): URL {
  if (value.length > MAX_WEBFETCH_URL_CHARS) {
    throw webFetchError("InvalidUrl", "URL is too long", {
      maxLength: MAX_WEBFETCH_URL_CHARS,
      urlLength: value.length,
    });
  }

  let url: URL;
  try {
    url = new URL(value.trim());
  } catch (error) {
    throw webFetchError("InvalidUrl", `Invalid URL: ${value}`, { url: value }, error);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw webFetchError("UnsupportedProtocol", "WebFetch only supports http and https URLs", {
      protocol: url.protocol,
      url: value,
    });
  }

  if (url.username || url.password) {
    throw webFetchError("CredentialsInUrl", "WebFetch URLs must not include credentials", {
      url: redactUrlCredentials(url),
    });
  }

  // provider-visible WebFetch 约定会把模型传入的 HTTP URL 升级成 HTTPS 后再出站请求。
  // 例外：用户开启内网访问后，指向本机或内网的地址保持原协议，因为内网服务通常没有受信任的证书。
  const keepsHttp = options.allowPrivateNetwork === true && isWebFetchPrivateNetworkTarget(url);
  if (url.protocol === "http:" && !keepsHttp) {
    url.protocol = "https:";
  }

  assertPublicHost(url, options);
  return url;
}

export function resolveRedirectUrl(location: string, currentUrl: URL): URL {
  try {
    return new URL(location, currentUrl);
  } catch (error) {
    throw webFetchError(
      "UnsafeRedirect",
      `Redirect Location is not a valid URL: ${location}`,
      {
        location,
        url: currentUrl.toString(),
      },
      error,
    );
  }
}

export function isPermittedRedirect(
  from: URL,
  to: URL,
  options: WebFetchEgressOptions = {},
): boolean {
  if (to.username || to.password) {
    return false;
  }

  if (!isPublicHost(to, options)) {
    return false;
  }

  if (from.protocol !== to.protocol || effectivePort(from) !== effectivePort(to)) {
    return false;
  }

  if (!sameHostModuloWww(from.hostname, to.hostname)) {
    return false;
  }

  return true;
}

export function redactUrlCredentials(url: URL): string {
  const clone = new URL(url);
  clone.username = "";
  clone.password = "";
  return clone.toString();
}

function assertPublicHost(url: URL, options: WebFetchEgressOptions): void {
  const blocked = getBlockedHostReason(url, options);
  if (!blocked) return;
  throw webFetchError("InvalidUrl", blocked.message, {
    hostname: blocked.hostname,
    url: url.toString(),
  });
}

function isPublicHost(url: URL, options: WebFetchEgressOptions): boolean {
  return getBlockedHostReason(url, options) === undefined;
}

function getBlockedHostReason(
  url: URL,
  options: WebFetchEgressOptions,
): { hostname: string; message: string } | undefined {
  const hostname = normalizeHostname(url.hostname);
  if (hostname.length === 0) {
    return { hostname, message: "URL must include a hostname" };
  }

  // URL 层只负责稳定的形态过滤；WebFetch 的本地字面量 IP egress
  // guard 贴近每次真实 GET，普通域名不再做 DNS preflight。
  if (isWebFetchIpLiteral(hostname)) {
    return undefined;
  }

  // 用户开启内网访问后，本机主机名、*.local 和不含点的内网主机名放行；
  // 其余形态仍走下面的公网主机名检查。
  if (options.allowPrivateNetwork === true && isWebFetchPrivateNetworkTarget(url)) {
    return undefined;
  }

  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    return {
      hostname,
      message:
        "WebFetch 只能访问公网主机名，不能访问 localhost 或 .local 主机。这是出于安全考虑的限制，用于防止联网工具访问本机和内网服务；如需访问，可让用户在设置的联网工具里开启“允许网页抓取访问本机和内网”。",
    };
  }

  const ipVersion = getIpAddressVersion(hostname);
  const blockedIp = ipVersion === 0 ? undefined : getPublicEgressIpBlockReason(hostname);
  if (blockedIp && ipVersion === 4) {
    return { hostname, message: "WebFetch blocks non-public IPv4 hosts" };
  }
  if (blockedIp && ipVersion === 6) {
    return { hostname, message: "WebFetch blocks non-public IPv6 hosts" };
  }

  if (ipVersion === 0 && hostname.split(".").length < 2) {
    return { hostname, message: "Invalid URL" };
  }

  return undefined;
}

function normalizeHostname(hostname: string): string {
  return normalizeIpAddressLiteral(hostname);
}

function effectivePort(url: URL): string {
  if (url.port) return url.port;
  return url.protocol === "https:" ? "443" : "80";
}

function sameHostModuloWww(left: string, right: string): boolean {
  return stripWww(left) === stripWww(right);
}

function stripWww(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}
