import type { Context, Hono } from "hono";
import type { HubContext } from "../context.js";
import { serveFileFromRoot } from "../http/staticFiles.js";

const ADMIN_PAGE_PREFIX = "/admin";
const HASHED_ASSET_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * 管理页只加载同源资源，禁止被嵌入其它页面，避免点击劫持。
 * 样式额外允许内联：界面组件库在运行时向页面注入 style 元素，无法预先写进静态文件；
 * 脚本、字体与连接仍只允许同源（回退到 default-src），不因此放宽。
 */
const PAGE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

/**
 * 管理页单页应用的静态托管。带扩展名的路径是资源：缺失时返回 404，不回退到入口页，
 * 否则脚本请求会拿到 HTML 而难以排查；不带扩展名的路径是前端路由，一律返回入口页。
 */
export function registerAdminWebRoutes(app: Hono, hub: HubContext): void {
  const { webDir } = hub.config.admin;

  const serveIndex = async (c: Context): Promise<Response> =>
    (await serveFileFromRoot(webDir, "/index.html", {
      method: c.req.method,
      headers: PAGE_SECURITY_HEADERS,
    })) ?? c.text("管理页未部署（未找到 index.html）", 404);

  const servePage = async (c: Context): Promise<Response> => {
    const relative = new URL(c.req.url).pathname.slice(ADMIN_PAGE_PREFIX.length);
    const lastSegment = relative.slice(relative.lastIndexOf("/") + 1);
    if (!lastSegment.includes(".")) return serveIndex(c);
    return (
      (await serveFileFromRoot(webDir, relative, {
        method: c.req.method,
        cacheControl: relative.startsWith("/assets/") ? HASHED_ASSET_CACHE_CONTROL : undefined,
        headers: PAGE_SECURITY_HEADERS,
      })) ?? c.text("Not Found", 404)
    );
  };

  app.on(["GET", "HEAD"], [ADMIN_PAGE_PREFIX, `${ADMIN_PAGE_PREFIX}/*`], servePage);
}
