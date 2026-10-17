import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { HubContext } from "../context.js";
import type { AdminAuth } from "./adminAuth.js";
import { ADMIN_SESSION_COOKIE_MAX_AGE_SECONDS } from "./adminAuth.js";
import { resolvePublicOrigin } from "../http/publicUrl.js";
import { AdminHttpError } from "./adminError.js";

export const SESSION_COOKIE_NAME = "hub_admin_session";
const CSRF_HEADER_NAME = "x-hub-admin";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

type AdminCredential = "bearer" | "session";

/**
 * 请求携带 Authorization 头时只按令牌判定，不回退到 Cookie：
 * 脚本调用出错时应明确得到 401，而不是被浏览器遗留的会话悄悄放行。
 */
function identifyCredential(c: Context, auth: AdminAuth): AdminCredential | null {
  const authorization = c.req.header("authorization");
  if (authorization !== undefined) {
    const match = /^Bearer\s+(.+)$/iu.exec(authorization);
    return match && auth.matchesToken(match[1]!.trim()) ? "bearer" : null;
  }
  const sessionId = getCookie(c, SESSION_COOKIE_NAME);
  return sessionId && auth.hasSession(sessionId) ? "session" : null;
}

/** 可视为同源的主机：请求自身的 Host、反向代理声明的转发主机，以及显式配置的对外地址。 */
function trustedHosts(c: Context, hub: HubContext): Set<string> {
  const hosts = new Set([new URL(c.req.url).host]);
  const forwarded = c.req.header("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwarded) hosts.add(forwarded);
  if (hub.config.publicUrl) hosts.add(new URL(hub.config.publicUrl).host);
  return hosts;
}

/**
 * Cookie 会被浏览器自动携带，因此写请求需要额外证明来自管理页本身：
 * 自定义请求头会使跨站请求先触发预检（Hub 不提供 CORS，预检必然失败）；
 * 带 Origin 时其主机还必须可信，用于拒绝其它站点页面发起的请求。
 */
function assertSameSiteRequest(c: Context, hub: HubContext): void {
  if (c.req.header(CSRF_HEADER_NAME) !== "1") {
    throw new AdminHttpError(403, `缺少请求头 ${CSRF_HEADER_NAME}: 1`);
  }
  const origin = c.req.header("origin");
  if (origin === undefined) return;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AdminHttpError(403, "Origin 不合法");
  }
  if (!trustedHosts(c, hub).has(originHost)) throw new AdminHttpError(403, "不允许跨站请求");
}

export function createAdminGuard(auth: AdminAuth, hub: HubContext): MiddlewareHandler {
  return async (c, next) => {
    const credential = identifyCredential(c, auth);
    if (!credential) throw new AdminHttpError(401, "需要有效的管理令牌或登录会话");
    if (credential === "session" && !SAFE_METHODS.has(c.req.method)) assertSameSiteRequest(c, hub);
    if (credential === "session")
      setCookie(c, SESSION_COOKIE_NAME, getCookie(c, SESSION_COOKIE_NAME)!, {
        httpOnly: true,
        sameSite: "Strict",
        path: "/admin",
        maxAge: ADMIN_SESSION_COOKIE_MAX_AGE_SECONDS,
        secure: resolvePublicOrigin(c, hub.config.publicUrl).startsWith("https:"),
      });
    await next();
  };
}
