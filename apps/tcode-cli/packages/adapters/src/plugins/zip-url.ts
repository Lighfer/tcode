import { readProductEndpointEnv, resolveRuntimeTCodeEndpointOrigin } from "@tcode/shared";

const ZIP_DENIED_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "set-cookie",
]);

export function validateZipHeaders(headers: Record<string, string> | undefined): void {
  if (!headers) return;
  for (const [key, value] of Object.entries(headers)) {
    if (ZIP_DENIED_HEADERS.has(key.toLowerCase())) {
      throw new Error(`Plugin zip source header is not allowed: ${key}`);
    }
    if (typeof value !== "string") {
      throw new Error(`Plugin zip source header must be a string: ${key}`);
    }
  }
}

/**
 * 下载地址必须是 HTTPS；http 仅放行回环地址与 TCode 服务端点同源的地址。
 * 后者是内网 Hub 托管的插件包（Hub 自身以 http 提供服务）；不放行任意内网 http 地址，
 * 避免第三方市场借插件下载去探测内网。sha256 校验对所有来源一律强制。
 */
export function validateZipDownloadUrl(
  value: string,
  env: Record<string, string | undefined> = readProductEndpointEnv(),
): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Plugin zip source URL is invalid: ${value}`);
  }
  if (url.protocol === "https:") return;
  if (
    url.protocol === "http:" &&
    (isLoopbackHost(url.hostname) || isTCodeEndpointOrigin(url, env))
  ) {
    return;
  }
  throw new Error(`Plugin zip source URL must be HTTPS: ${value}`);
}

function isTCodeEndpointOrigin(url: URL, env: Record<string, string | undefined>): boolean {
  try {
    return url.origin === resolveRuntimeTCodeEndpointOrigin(env);
  } catch {
    return false;
  }
}

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "[::1]" ||
    isIpv4LoopbackHost(normalized)
  );
}

function isIpv4LoopbackHost(hostname: string): boolean {
  const match = /^127(?:\.(\d{1,3})){3}$/u.exec(hostname);
  if (!match) return false;
  return hostname
    .split(".")
    .every((part) => Number.parseInt(part, 10) >= 0 && Number.parseInt(part, 10) <= 255);
}

export function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}
