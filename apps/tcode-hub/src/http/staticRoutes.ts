import type { Context, Hono } from "hono";
import type { HubContext } from "../context.js";
import { serveFileFromRoot } from "./staticFiles.js";

const HASHED_ASSET_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * 静态资源分两个根目录：
 * - 数据目录下的 static：更新源、远程运行时资产等由管理员上传的文件；
 * - 落地页构建产物 web：分享页 SPA 及其带哈希的资源。
 * 分享页路由统一回退到 index.html，由前端解析分享码。
 */
export function registerStaticRoutes(app: Hono, hub: HubContext): void {
  const serveLandingPage = async (c: Context): Promise<Response> =>
    (await serveFileFromRoot(hub.config.webDir, "/index.html", { method: c.req.method })) ??
    c.text("分享落地页未部署", 404);

  app.get("/share/:code", serveLandingPage);
  app.get("/cn/share/:code", serveLandingPage);

  app.on(["GET", "HEAD"], "*", async (c) => {
    const { pathname } = new URL(c.req.url);
    const method = c.req.method;
    const fromStatic = await serveFileFromRoot(hub.paths.staticDir, pathname, { method });
    if (fromStatic) return fromStatic;
    const fromWeb = await serveFileFromRoot(hub.config.webDir, pathname, {
      method,
      cacheControl: pathname.startsWith("/assets/") ? HASHED_ASSET_CACHE_CONTROL : undefined,
    });
    if (fromWeb) return fromWeb;
    return pathname === "/" ? c.text("TCode Hub 运行中") : c.text("Not Found", 404);
  });
}
