import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { HubContext } from "../context.js";
import { errorEnvelope, okEnvelope } from "../http/envelope.js";
import { resolvePublicOrigin } from "../http/publicUrl.js";
import { ADMIN_SESSION_COOKIE_MAX_AGE_SECONDS, AdminAuth } from "./adminAuth.js";
import { readTextBody } from "./adminBody.js";
import { registerAdminContentRoutes } from "./adminContentRoutes.js";
import { AdminHttpError } from "./adminError.js";
import { createAdminGuard, SESSION_COOKIE_NAME } from "./adminGuard.js";
import { registerAdminSkillRoutes } from "./adminSkillRoutes.js";
import { registerAdminPluginRoutes } from "./adminPluginRoutes.js";
import { registerAdminMirrorRoutes } from "./adminMirrorRoutes.js";
import { registerAdminSceneRoutes } from "./adminSceneRoutes.js";
import { registerAdminPresetRoutes } from "./adminPresetRoutes.js";
import { registerAdminStaticRoutes } from "./adminStaticRoutes.js";
import { registerAdminTerminalRoutes } from "./adminTerminalRoutes.js";
import { registerAdminWebRoutes } from "./adminWebRoutes.js";
import { registerAdminUsageRoutes } from "./adminUsageRoutes.js";

const LOGIN_BODY_LIMIT_BYTES = 4096;
const SESSION_COOKIE_PATH = "/admin";

async function readLoginToken(c: Context): Promise<string> {
  let payload: unknown;
  try {
    payload = JSON.parse(await readTextBody(c, LOGIN_BODY_LIMIT_BYTES));
  } catch (error) {
    if (error instanceof AdminHttpError) throw error;
    throw new AdminHttpError(400, "请求体不是合法 JSON");
  }
  const token = (payload as { token?: unknown } | null)?.token;
  if (typeof token !== "string")
    throw new AdminHttpError(400, "请求体必须是含 token 字符串的 JSON 对象");
  return token.trim();
}

/**
 * 注册 /admin 下的全部路由。未配置令牌时只注册一个吞掉所有请求的 404 处理器，
 * 使 `/admin` 与不存在的路径无区别，也不会露出更新源目录里名为 admin 的子目录。
 */
export function registerAdminRoutes(
  app: Hono,
  hub: HubContext,
  loginFailureDelayMs?: number,
): void {
  const { token } = hub.config.admin;
  if (token === null) {
    app.all("/admin", (c) => c.text("Not Found", 404));
    app.all("/admin/*", (c) => c.text("Not Found", 404));
    return;
  }

  const auth = new AdminAuth(token, loginFailureDelayMs, hub.db);

  app.use("/admin/api/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  // 登录接口位于凭据校验之前注册：返回响应的处理器不会再进入后面的中间件。
  app.post("/admin/api/session", async (c) => {
    const outcome = await auth.login(await readLoginToken(c));
    if (outcome.kind === "throttled") {
      return c.json(errorEnvelope(429, "登录失败次数过多，请稍后再试"), 429, {
        "Retry-After": String(outcome.retryAfterSeconds),
      });
    }
    if (outcome.kind === "rejected") throw new AdminHttpError(401, "管理令牌不正确");
    setCookie(c, SESSION_COOKIE_NAME, outcome.sessionId, {
      httpOnly: true,
      sameSite: "Strict",
      path: SESSION_COOKIE_PATH,
      maxAge: ADMIN_SESSION_COOKIE_MAX_AGE_SECONDS,
      secure: resolvePublicOrigin(c, hub.config.publicUrl).startsWith("https:"),
    });
    return c.json(okEnvelope({ expiresAt: outcome.expiresAt }));
  });

  app.use("/admin/api/*", createAdminGuard(auth, hub));

  app.get("/admin/api/session", (c) => c.json(okEnvelope({ authenticated: true })));
  app.delete("/admin/api/session", (c) => {
    const sessionId = getCookie(c, SESSION_COOKIE_NAME);
    if (sessionId) auth.revoke(sessionId);
    deleteCookie(c, SESSION_COOKIE_NAME, { path: SESSION_COOKIE_PATH });
    return c.json(okEnvelope({ loggedOut: true }));
  });

  registerAdminContentRoutes(app, hub);
  registerAdminSceneRoutes(app, hub);
  registerAdminPresetRoutes(app, hub);
  registerAdminPluginRoutes(app, hub);
  registerAdminSkillRoutes(app, hub);
  registerAdminMirrorRoutes(app, hub);
  registerAdminStaticRoutes(app, hub);
  registerAdminTerminalRoutes(app, hub);
  registerAdminUsageRoutes(app, hub);

  app.all("/admin/api/*", () => {
    throw new AdminHttpError(404, "接口不存在");
  });
  registerAdminWebRoutes(app, hub);
}
