import { existsSync } from "node:fs";
import type { Hono } from "hono";
import { BUILTIN_RELEASE_URL_PATH } from "../config.js";
import type { HubContext } from "../context.js";
import { okEnvelope } from "./envelope.js";
import { resolvePublicOrigin } from "./publicUrl.js";

export const CLIENT_CONFIGS_SETTING_KEY = "client.configs";

/** 管理员未覆盖时的默认下发项：桌面上下文提示词随 Hub 启用。 */
const DEFAULT_CLIENT_CONFIGS: Readonly<Record<string, unknown>> = {
  desktopContextPrompt: { enabled: true, config_version: "hub" },
};

/**
 * 客户端启动配置与场景模板。
 * 配置项由管理员经 CLI 覆盖；内置模型目录一旦发布，其下载地址随配置自动下发。
 */
export function registerClientRoutes(app: Hono, hub: HubContext): void {
  app.get("/api/v1/client/configs", (c) => {
    const overrides = hub.settings.getJson<Record<string, unknown>>(CLIENT_CONFIGS_SETTING_KEY, {});
    const configs: Record<string, unknown> = { ...DEFAULT_CLIENT_CONFIGS, ...overrides };
    if (existsSync(hub.paths.builtinReleaseFile)) {
      const origin = resolvePublicOrigin(c, hub.config.publicUrl);
      configs.builtin_provider_config_json = `${origin}${BUILTIN_RELEASE_URL_PATH}`;
    }
    return c.json(okEnvelope({ configs }));
  });

  app.get("/api/v1/client/scenes", (c) => c.json({ code: 0, msg: "ok", data: hub.scenes.list() }));
}
