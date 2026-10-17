import type { HttpBindings } from "@hono/node-server";
import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { readJsonBody } from "../admin/adminBody.js";
import { AdminHttpError } from "../admin/adminError.js";
import { TerminalCredentialError } from "../store/terminals.js";
import { parseUsageBatch } from "../usage/usageInput.js";
import { okEnvelope } from "./envelope.js";

export function registerUsageRoutes(app: Hono, hub: HubContext): void {
  app.post("/api/v1/client/usage", async (c) => {
    c.header("Cache-Control", "no-store");
    const body = await readJsonBody(c, 128 * 1024);
    let input;
    try {
      input = parseUsageBatch(body);
    } catch {
      throw new AdminHttpError(400, "用量批次格式不正确");
    }
    try {
      const peer =
        (c.env as Partial<HttpBindings> | undefined)?.incoming?.socket.remoteAddress ?? null;
      hub.usage.ingest(input, peer);
    } catch (error) {
      if (error instanceof TerminalCredentialError) throw new AdminHttpError(403, error.message);
      throw error;
    }
    return c.json(okEnvelope({ accepted: input.events.length }));
  });
}
