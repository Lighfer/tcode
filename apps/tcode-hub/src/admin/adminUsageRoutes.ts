import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import { parseUsageQuery } from "../usage/usageInput.js";
import { AdminHttpError } from "./adminError.js";

export function registerAdminUsageRoutes(app: Hono, hub: HubContext): void {
  app.get("/admin/api/usage", (c) => {
    let query;
    try {
      query = parseUsageQuery(c.req.query());
    } catch {
      throw new AdminHttpError(400, "统计筛选条件不正确，请核对日期、分组和排序");
    }
    return c.json(okEnvelope({ ...hub.usage.query(query), terminals: hub.terminals.list() }));
  });
  app.get("/admin/api/ip-users", async (c) => c.json(okEnvelope(await hub.ipUsers())));
}
