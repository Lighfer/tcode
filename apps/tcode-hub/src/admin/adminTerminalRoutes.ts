import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import {
  HubMessageConflictError,
  HubMessageInputError,
  type PublishHubMessageInput,
} from "../store/hubMessages.js";
import { readJsonBody } from "./adminBody.js";
import { AdminHttpError } from "./adminError.js";

/** 终端和消息只从已有存储读写，沿用管理台的令牌、会话及写请求守卫。 */
export function registerAdminTerminalRoutes(app: Hono, hub: HubContext): void {
  app.get("/admin/api/terminals", (c) => {
    const models = hub.providerPresets.getSnapshot();
    return c.json(
      okEnvelope({
        terminals: hub.terminals.list(),
        modelVersion: { instanceId: models.instanceId, revision: models.revision },
      }),
    );
  });
  app.get("/admin/api/messages", (c) => c.json(okEnvelope({ messages: hub.messages.list() })));
  app.post("/admin/api/messages", async (c) => {
    const input = await readJsonBody(c, 64 * 1024);
    try {
      return c.json(okEnvelope({ message: hub.messages.publish(input as PublishHubMessageInput) }));
    } catch (error) {
      if (error instanceof HubMessageInputError) throw new AdminHttpError(400, error.message);
      if (error instanceof HubMessageConflictError) throw new AdminHttpError(409, error.message);
      throw error;
    }
  });
}
