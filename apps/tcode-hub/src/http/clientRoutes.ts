import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { toLegacyClientPreset } from "../store/providerPresets.js";
import { okEnvelope } from "./envelope.js";
import { projectClientModelSnapshot } from "./modelConfigProjection.js";

/**
 * 客户端配置、场景模板与受管模型配置。
 * 配置项由管理员经 CLI 或管理界面覆盖。
 */
export function registerClientRoutes(app: Hono, hub: HubContext): void {
  app.get("/api/v1/client/configs", (c) => {
    // 配置由 Hub 维护，客户端每次读取当前结果。
    c.header("Cache-Control", "no-store");
    const configs = hub.clientConfigs.effective();
    return c.json(okEnvelope({ configs }));
  });

  app.get("/api/v1/client/scenes", (c) => c.json({ code: 0, msg: "ok", data: hub.scenes.list() }));

  app.get("/api/v1/client/model-configs", (c) => {
    c.header("Cache-Control", "no-store");
    const snapshot = hub.providerPresets.getSnapshot();
    return c.json(
      okEnvelope(
        projectClientModelSnapshot(
          snapshot,
          c.req.header("X-TCode-Model-Capabilities"),
          c.req.header("X-TCode-Model-Parameters"),
        ),
      ),
    );
  });

  // 响应含 Key 明文，禁止中间缓存。
  app.get("/api/v1/client/provider-presets", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(okEnvelope({ presets: hub.providerPresets.list().map(toLegacyClientPreset) }));
  });
}
