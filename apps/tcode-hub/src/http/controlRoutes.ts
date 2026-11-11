import type { HttpBindings } from "@hono/node-server";
import type { Context, Hono } from "hono";
import { ControlInputError } from "../control/controlInput.js";
import type { ControlSyncInput } from "../control/controlInput.js";
import type { HubContext } from "../context.js";
import { HubMessageInputError } from "../store/hubMessages.js";
import {
  TerminalCapacityError,
  TerminalCredentialError,
  TerminalInputError,
} from "../store/terminals.js";
import { logTerminalCapacityRejection } from "./clientRateLimit.js";
import { errorEnvelope, okEnvelope } from "./envelope.js";
import { projectClientModelSnapshot } from "./modelConfigProjection.js";

const MAX_CONTROL_BODY_BYTES = 32 * 1024;

class ControlBodyError extends Error {
  constructor(
    readonly status: 400 | 413,
    message: string,
  ) {
    super(message);
  }
}

async function readControlBody(c: Context): Promise<unknown> {
  const declaredLength = Number(c.req.header("content-length"));
  if (declaredLength > MAX_CONTROL_BODY_BYTES)
    throw new ControlBodyError(413, "控制同步请求超过 32 KiB");
  const reader = c.req.raw.body?.getReader();
  if (!reader) throw new ControlBodyError(400, "控制同步请求不能为空");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > MAX_CONTROL_BODY_BYTES) {
        await reader.cancel();
        throw new ControlBodyError(413, "控制同步请求超过 32 KiB");
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ControlBodyError(400, "控制同步请求不是合法 JSON");
  }
}

export function registerControlRoutes(app: Hono, hub: HubContext): void {
  app.post("/api/v1/client/control/sync", async (c) => {
    c.header("Cache-Control", "no-store");
    try {
      const body = await readControlBody(c);
      // 只相信 Node HTTP 连接的来源，客户端载荷与转发头不能替代实际 IP。
      const address =
        (c.env as Partial<HttpBindings> | undefined)?.incoming?.socket.remoteAddress ?? null;
      const reply = await hub.control.sync(body as ControlSyncInput, address, c.req.raw.signal);
      // 0.0.6与0.0.8均严格解码；新参数须独立协商，不能污染旧图片字段。
      const models = reply.models
        ? projectClientModelSnapshot(
            reply.models,
            c.req.header("X-TCode-Model-Capabilities"),
            c.req.header("X-TCode-Model-Parameters"),
          )
        : null;
      return c.json(okEnvelope({ ...reply, models }));
    } catch (error) {
      if (error instanceof ControlBodyError)
        return c.json(errorEnvelope(error.status, error.message), error.status);
      if (error instanceof TerminalCredentialError)
        return c.json(errorEnvelope(403, error.message), 403);
      if (error instanceof TerminalCapacityError) {
        logTerminalCapacityRejection(error);
        return c.json(errorEnvelope(503, error.message), 503);
      }
      if (
        error instanceof ControlInputError ||
        error instanceof TerminalInputError ||
        error instanceof HubMessageInputError
      ) {
        return c.json(errorEnvelope(400, error.message), 400);
      }
      throw error;
    }
  });
}
