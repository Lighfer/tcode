import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { okEnvelope } from "./envelope.js";
export function registerSkillRoutes(app: Hono, hub: HubContext) {
  app.get("/api/v1/client/skills", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(okEnvelope({ skills: hub.skills.list() }));
  });
  app.get("/api/v1/client/skills/:id/packages/:sha", async (c) => {
    try {
      return new Response(await hub.skills.bytes(c.req.param("id"), c.req.param("sha")), {
        headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" },
      });
    } catch {
      return c.text("技能版本不存在或已下架", 404);
    }
  });
}
