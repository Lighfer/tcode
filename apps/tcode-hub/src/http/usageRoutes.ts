import type { HttpBindings } from "@hono/node-server";
import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { readJsonBody } from "../admin/adminBody.js";
import { AdminHttpError } from "../admin/adminError.js";
import { logWarn } from "../logger.js";
import { TerminalCapacityError, TerminalCredentialError } from "../store/terminals.js";
import { parseUsageBatch } from "../usage/usageInput.js";
import { describeUsageBatchRejection } from "../usage/usageRejection.js";
import { logTerminalCapacityRejection } from "./clientRateLimit.js";
import { okEnvelope } from "./envelope.js";

export function registerUsageRoutes(app: Hono, hub: HubContext): void {
  app.post("/api/v1/client/usage", async (c) => {
    c.header("Cache-Control", "no-store");
    const body = await readJsonBody(c, 128 * 1024);
    let input;
    try {
      input = parseUsageBatch(body);
    } catch (error) {
      // 响应保持固定提示；具体原因只写日志（原先在此吞掉原因，客户端「用量不显示」时无从排查）。
      logWarn(describeUsageBatchRejection(body, error));
      throw new AdminHttpError(400, "用量批次格式不正确");
    }
    try {
      const peer =
        (c.env as Partial<HttpBindings> | undefined)?.incoming?.socket.remoteAddress ?? null;
      hub.usage.ingest(input, peer);
    } catch (error) {
      if (error instanceof TerminalCredentialError) throw new AdminHttpError(403, error.message);
      if (error instanceof TerminalCapacityError) {
        logTerminalCapacityRejection(error);
        throw new AdminHttpError(503, error.message);
      }
      throw error;
    }
    return c.json(okEnvelope({ accepted: input.events.length }));
  });
}
