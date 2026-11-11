import type { Hono } from "hono";
import { ZodError } from "zod";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import {
  HubMessageConflictError,
  HubMessageInputError,
  type PublishHubMessageInput,
} from "../store/hubMessages.js";
import {
  parseTerminalCleanupInput,
  parseTerminalDeleteInput,
} from "../store/terminalRemovalInput.js";
import { TerminalOnlineError } from "../store/terminals.js";
import { readJsonBody } from "./adminBody.js";
import { AdminHttpError } from "./adminError.js";

/** 把输入校验失败与在线终端冲突转成管理接口的 400 / 409。 */
function removalFailure(error: unknown): unknown {
  if (error instanceof ZodError)
    return new AdminHttpError(400, "请求参数不正确，请核对终端标识与天数");
  if (error instanceof TerminalOnlineError) return new AdminHttpError(409, error.message);
  return error;
}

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
  app.post("/admin/api/terminals/delete", async (c) => {
    const body = await readJsonBody(c, 64 * 1024);
    try {
      const { ids, dryRun } = parseTerminalDeleteInput(body);
      return c.json(okEnvelope({ dryRun, ...(await hub.terminals.removeByIds(ids, dryRun)) }));
    } catch (error) {
      throw removalFailure(error);
    }
  });
  app.post("/admin/api/terminals/cleanup", async (c) => {
    const body = await readJsonBody(c, 4 * 1024);
    try {
      const { offlineDays, dryRun } = parseTerminalCleanupInput(body);
      return c.json(
        okEnvelope({ dryRun, ...(await hub.terminals.removeStale(offlineDays, dryRun)) }),
      );
    } catch (error) {
      throw removalFailure(error);
    }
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
