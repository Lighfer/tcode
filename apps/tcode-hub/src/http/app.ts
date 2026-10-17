import { Hono } from "hono";
import { AdminHttpError } from "../admin/adminError.js";
import { registerAdminRoutes } from "../admin/adminRoutes.js";
import type { HubContext } from "../context.js";
import { logError, logInfo } from "../logger.js";
import { ShareError } from "../share/shareErrors.js";
import { registerSkillRoutes } from "./skillRoutes.js";
import { registerClientRoutes } from "./clientRoutes.js";
import { registerControlRoutes } from "./controlRoutes.js";
import { registerUsageRoutes } from "./usageRoutes.js";
import { errorEnvelope } from "./envelope.js";
import { registerMarketplaceRoutes } from "./marketplaceRoutes.js";
import { registerShareRoutes } from "./shareRoutes.js";
import { registerStaticRoutes } from "./staticRoutes.js";

export interface HubAppOptions {
  /** 管理台登录失败后的固定响应延迟（毫秒），默认 400；仅测试为避免拖慢用例而关闭。 */
  adminLoginFailureDelayMs?: number;
}

export function createHubApp(hub: HubContext, options: HubAppOptions = {}): Hono {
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
  registerSkillRoutes(app, hub);
  registerControlRoutes(app, hub);
  registerUsageRoutes(app, hub);
  registerMarketplaceRoutes(app, hub);
  registerShareRoutes(app, hub);
  registerAdminRoutes(app, hub, options.adminLoginFailureDelayMs);
  registerStaticRoutes(app, hub);

  app.onError((error, c) => {
    if (error instanceof ShareError) {
      return c.json(errorEnvelope(error.code, error.message), error.status);
    }
    if (error instanceof AdminHttpError) {
      return c.json(errorEnvelope(error.status, error.message), error.status);
    }
    logError(`处理 ${c.req.method} ${new URL(c.req.url).pathname} 时出现未预期错误`, error);
    return c.json(errorEnvelope(500, "服务内部错误"), 500);
  });

  return app;
}
