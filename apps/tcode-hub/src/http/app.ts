import { Hono } from "hono";
import { AdminHttpError } from "../admin/adminError.js";
import { registerAdminRoutes } from "../admin/adminRoutes.js";
import type { HubContext } from "../context.js";
import { logError } from "../logger.js";
import { resolveShareRequestId } from "../share/shareRequestId.js";
import { ShareError } from "../share/shareErrors.js";
import { registerSkillRoutes } from "./skillRoutes.js";
import { registerClientRoutes } from "./clientRoutes.js";
import { ClientRateLimiter, createClientRateLimit } from "./clientRateLimit.js";
import { registerControlRoutes } from "./controlRoutes.js";
import { registerUsageRoutes } from "./usageRoutes.js";
import { errorEnvelope } from "./envelope.js";
import { registerMarketplaceRoutes } from "./marketplaceRoutes.js";
import { RequestStats, createAccessLog } from "./requestStats.js";
import { registerShareRoutes } from "./shareRoutes.js";
import { registerStaticRoutes } from "./staticRoutes.js";

export interface HubAppOptions {
  /** 管理台登录失败后的固定响应延迟（毫秒），默认 400；仅测试为避免拖慢用例而关闭。 */
  adminLoginFailureDelayMs?: number;
  /**
   * 请求统计。高频请求（健康检查、控制同步、用量上报）成功时只计入这里，不写访问日志；
   * 运行状态日志从同一份统计取数。不传入时使用内部统计，仅过滤日志。
   */
  requestStats?: RequestStats;
  /** 客户端写接口限速使用的时钟（毫秒），默认 `Date.now`；仅测试注入以便精确推进时间。 */
  clientRateLimitNow?: () => number;
}

export function createHubApp(hub: HubContext, options: HubAppOptions = {}): Hono {
  const app = new Hono();

  app.use("*", createAccessLog(options.requestStats ?? new RequestStats()));

  app.get("/healthz", (c) => c.json({ status: "ok", service: "tcode-hub" }));
  registerClientRoutes(app, hub);
  registerSkillRoutes(app, hub);
  // 限速必须先于路由注册：超限请求在读取请求体之前就被拒绝；两个接口共用同一只桶（按来源地址）。
  const { ratePerSecond, burst } = hub.config.clients;
  if (ratePerSecond > 0) {
    const limit = createClientRateLimit(
      new ClientRateLimiter({ ratePerSecond, burst, now: options.clientRateLimitNow }),
    );
    app.post("/api/v1/client/control/sync", limit);
    app.post("/api/v1/client/usage", limit);
  }
  registerControlRoutes(app, hub);
  registerUsageRoutes(app, hub);
  registerMarketplaceRoutes(app, hub);
  registerShareRoutes(app, hub);
  registerAdminRoutes(app, hub, options.adminLoginFailureDelayMs);
  registerStaticRoutes(app, hub);

  app.onError((error, c) => {
    if (error instanceof ShareError) {
      const requestId = resolveShareRequestId(c);
      c.header("x-request-id", requestId);
      return c.json(
        errorEnvelope(error.code, error.message, {
          logid: requestId,
          ...(error.rejection === undefined ? {} : { data: error.rejection }),
        }),
        error.status,
      );
    }
    if (error instanceof AdminHttpError) {
      return c.json(errorEnvelope(error.status, error.message), error.status);
    }
    logError(`处理 ${c.req.method} ${new URL(c.req.url).pathname} 时出现未预期错误`, error);
    return c.json(errorEnvelope(500, "服务内部错误"), 500);
  });

  return app;
}
