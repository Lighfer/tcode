import { existsSync } from "node:fs";
import type { Hono } from "hono";
import { BUILTIN_RELEASE_URL_PATH } from "../config.js";
import type { HubContext } from "../context.js";
import { toClientPreset } from "../store/providerPresets.js";
import { okEnvelope } from "./envelope.js";
import { resolvePublicOrigin } from "./publicUrl.js";

/**
 * 客户端启动配置、场景模板与推荐模型配置。
 * 配置项由管理员经 CLI 或管理界面覆盖；内置模型目录一旦发布，其下载地址随配置自动下发。
 */
export function registerClientRoutes(app: Hono, hub: HubContext): void {
  app.get("/api/v1/client/configs", (c) => {
    const configs = hub.clientConfigs.effective();
    if (existsSync(hub.paths.builtinReleaseFile)) {
      const origin = resolvePublicOrigin(c, hub.config.publicUrl);
      configs.builtin_provider_config_json = `${origin}${BUILTIN_RELEASE_URL_PATH}`;
    }
    return c.json(okEnvelope({ configs }));
  });

  app.get("/api/v1/client/scenes", (c) => c.json({ code: 0, msg: "ok", data: hub.scenes.list() }));

  // 响应含 Key 明文，禁止中间缓存。
  app.get("/api/v1/client/provider-presets", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(okEnvelope({ presets: hub.providerPresets.list().map(toClientPreset) }));
  });
}
