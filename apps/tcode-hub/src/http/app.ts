import { Hono } from "hono";
import type { HubContext } from "../context.js";
import { logError, logInfo } from "../logger.js";
import { ShareError } from "../share/shareErrors.js";
import { registerClientRoutes } from "./clientRoutes.js";
import { errorEnvelope } from "./envelope.js";
import { registerMarketplaceRoutes } from "./marketplaceRoutes.js";
import { registerShareRoutes } from "./shareRoutes.js";
import { registerStaticRoutes } from "./staticRoutes.js";

export function createHubApp(hub: HubContext): Hono {
  const app = new Hono();

  // 访问日志只记录路径，不记录查询串，避免带签名的下载地址进入日志。
  app.use("*", async (c, next) => {
    const startedAt = Date.now();
    await next();
    logInfo(
      `${c.req.method} ${new URL(c.req.url).pathname} -> ${c.res.status} (${Date.now() - startedAt}ms)`,
    );
  });

  app.get("/healthz", (c) => c.json({ status: "ok", service: "tcode-hub" }));
  registerClientRoutes(app, hub);
  registerMarketplaceRoutes(app, hub);
  registerShareRoutes(app, hub);
  registerStaticRoutes(app, hub);

  app.onError((error, c) => {
    if (error instanceof ShareError) {
      return c.json(errorEnvelope(error.code, error.message), error.status);
    }
    logError(`处理 ${c.req.method} ${new URL(c.req.url).pathname} 时出现未预期错误`, error);
    return c.json(errorEnvelope(500, "服务内部错误"), 500);
  });

  return app;
}
