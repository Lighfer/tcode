import type { Context } from "hono";

/**
 * 对外可访问的 Hub 地址：显式配置优先；否则取请求的 Host，
 * 并允许反向代理通过 X-Forwarded-Proto 声明外部协议（例如 TLS 在代理层终止）。
 */
export function resolvePublicOrigin(c: Context, configuredPublicUrl: string | null): string {
  if (configuredPublicUrl) return configuredPublicUrl;
  const requestUrl = new URL(c.req.url);
  const forwardedProto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol =
    forwardedProto === "https" || forwardedProto === "http"
      ? `${forwardedProto}:`
      : requestUrl.protocol;
  return `${protocol}//${requestUrl.host}`;
}
