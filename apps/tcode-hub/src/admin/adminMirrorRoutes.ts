import type { Hono } from "hono";
import { z } from "zod";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import { readJsonBody } from "./adminBody.js";
import { AdminHttpError } from "./adminError.js";

export function registerAdminMirrorRoutes(app: Hono, hub: HubContext): void {
  app.get("/admin/api/plugin-mirror", (c) => c.json(okEnvelope(hub.mirror.status())));
  app.put("/admin/api/plugin-mirror", async (c) => {
    const parsed = z
      .object({ enabled: z.boolean() })
      .strict()
      .safeParse(await readJsonBody(c, 1024));
    if (!parsed.success) throw new AdminHttpError(400, "镜像开关必须为 enabled 布尔值");
    hub.mirror.setEnabled(parsed.data.enabled);
    return c.json(okEnvelope(hub.mirror.status()));
  });
  app.post("/admin/api/plugin-mirror/refresh", async (c) => {
    if (!hub.mirror.status().enabled) throw new AdminHttpError(409, "请先启用官方插件镜像");
    try {
      await hub.mirror.refresh();
    } catch {
      throw new AdminHttpError(502, "官方目录暂不可用，已保留原缓存，请稍后重试");
    }
    return c.json(okEnvelope(hub.mirror.status()));
  });
  app.put("/admin/api/plugin-mirror/plugins/:name", async (c) => {
    const parsed = z
      .object({ hidden: z.boolean() })
      .strict()
      .safeParse(await readJsonBody(c, 1024));
    if (!parsed.success) throw new AdminHttpError(400, "插件可见性必须为 hidden 布尔值");
    try {
      hub.mirror.setHidden(c.req.param("name"), parsed.data.hidden);
    } catch {
      throw new AdminHttpError(404, "官方插件未登记");
    }
    return c.json(okEnvelope(hub.mirror.status()));
  });
}
