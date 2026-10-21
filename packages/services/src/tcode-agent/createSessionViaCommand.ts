import { resolveWorkspaceKey } from "@tcode/shared";
import { deriveSessionCreationId } from "@tcode/shared/node";
import type { ITCodeAgentService, TCodeAgentCreateSessionParams } from "./tcodeAgent.js";
import { assertV4CommandAckOk, createHostCommandEnvelope } from "./tcodeV4HostCommand.js";

/**
 * 兼容任务门面的普通新建也使用原生命令。组织预留、ID 证明和命令去重只有一条路径，
 * 不能把 Host 生成的随机 ID 塞进禁止外部覆盖的 legacy session/create。
 */
export async function createSessionViaCommand(
  params: TCodeAgentCreateSessionParams,
  service: Pick<ITCodeAgentService, "sendConversationCommandV4" | "readSession">,
) {
  if (params.importedHistory) throw new Error("历史导入必须使用原导入协议");
  const workspaceId = resolveWorkspaceKey(params);
  const envelope = createHostCommandEnvelope({
    type: "createSession",
    sessionId: null,
    ...params.creationCommand,
    payload: {
      workspaceId,
      projectId: params.projectId ?? null,
      ...(params.additionalDirectories !== undefined
        ? { additionalDirectories: params.additionalDirectories }
        : {}),
      // 兼容旧门面的即时创建缺省；普通 UI 不传此字段，仍遵守原生草稿 deferred 规则。
      persistence: params.persistence ?? "immediate",
      ...(params.parentSessionId ? { parentSessionId: params.parentSessionId } : {}),
      ...(params.mcpServers ? { mcpServers: params.mcpServers } : {}),
      ...(params.toolAllowlist ? { toolAllowlist: params.toolAllowlist } : {}),
      ...(params.toolDenylist ? { toolDenylist: params.toolDenylist } : {}),
      ...(params.titleGenerationEnabled !== undefined
        ? { titleGenerationEnabled: params.titleGenerationEnabled }
        : {}),
      config: {
        ...(params.model ? { modelSelection: params.model } : {}),
        ...(params.mode ? { mode: params.mode } : {}),
        ...(params.thoughtLevel ? { thought: params.thoughtLevel } : {}),
      },
    },
  });
  const expectedId = deriveSessionCreationId(workspaceId, envelope.clientId, envelope.commandId);
  if (params.sessionId && params.sessionId !== expectedId)
    throw new Error("普通创建不能指定其他会话 ID");
  const ack = assertV4CommandAckOk(
    "createSession",
    await service.sendConversationCommandV4({ ...params, envelope }),
    "创建任务失败",
  );
  const sessionId =
    ack.result?.type === "createSession"
      ? ack.result.sessionId
      : ack.status === "duplicate"
        ? expectedId
        : undefined;
  if (!sessionId) throw new Error("创建任务未返回可核实的会话身份");
  // ACK 只证明创建已接纳，完整状态继续从原运行时读取，不在门面里拼造快照。
  return service.readSession({ ...params, sessionId });
}
