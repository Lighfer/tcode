import { tcodeAutomationPauseParamsSchema, type TCodeProtocolRequest } from "@tcode/shared";
import type { TCodeProtocolClient } from "./tcodeProtocolClient.js";
import type { AutomationService } from "../session/automationService.js";

/** 只使用当前Host连接捕获的工作区归属；wire不允许附带或覆盖工作区。 */
export async function handleAutomationPauseRequest(
  client: Pick<TCodeProtocolClient, "respond" | "respondError">,
  request: TCodeProtocolRequest,
  service: Pick<AutomationService, "pause">,
  workspace: { workspacePath: string; workspaceIdentity?: string },
): Promise<void> {
  const parsed = tcodeAutomationPauseParamsSchema.safeParse(request.params);
  if (!parsed.success) {
    await client.respondError(request.id, {
      code: -32602,
      message: "自动化暂停参数无效",
      data: parsed.error.flatten(),
    });
    return;
  }
  try {
    await client.respond(request.id, {
      paused: await service.pause(parsed.data.automationId, workspace),
    });
  } catch (error) {
    await client.respondError(request.id, {
      code: -32603,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
