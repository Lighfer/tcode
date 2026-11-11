import {
  commandPayloadSchemas,
  normalizeCommandContextProjectName,
  type CommandEnvelope,
} from "@tcode/shared/tcode-protocol-v4";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { TCodeAgentSessionTarget } from "./tcodeAgent.js";
import type { TCodeAgentWorkspaceTarget } from "./tcodeAgentPluginParams.js";

/**
 * 为发往 CLI 的会话命令写入所属项目名（`envelope.context.projectName`）。
 *
 * Host 是 `context` 的唯一写入者：调用方（渲染进程、手机远控）自带的 `context` 一律丢弃，
 * 否则调用方可以伪造 Hub 受管模型请求头里的项目名。
 *
 * - 没有注入解析器、信封不指向任何会话、会话没有所属项目或项目名为空：返回不带 `context` 的信封。
 * - 解析器抛错：不阻塞命令，返回不带 `context` 的信封，并记录警告（含会话 ID 与底层错误）。
 *   项目名只用于模型网关识别请求归属，不影响会话功能，不值得让用户的输入失败。
 *
 * 新建会话命令要求信封已经过会话预留（`payload.sessionId` 为稳定的新会话 ID），
 * 此时所属项目已记录在首发预留里，可以直接按该会话 ID 查询。
 */
export async function attachSessionProjectContext(input: {
  envelope: CommandEnvelope;
  target: TCodeAgentWorkspaceTarget;
  resolveSessionProjectName?: (target: TCodeAgentSessionTarget) => Promise<string | null>;
  logger: ServiceLogger;
}): Promise<CommandEnvelope> {
  const { context: _callerContext, ...withoutContext } = input.envelope;
  if (!input.resolveSessionProjectName) return withoutContext;

  const sessionId = resolveTargetSessionId(input.envelope);
  if (!sessionId) return withoutContext;

  // 只传目标身份，不把调用参数里的信封、项目归属等字段带进解析器。
  const sessionTarget: TCodeAgentSessionTarget = {
    workspacePath: input.target.workspacePath,
    ...(input.target.workspaceIdentity
      ? { workspaceIdentity: input.target.workspaceIdentity }
      : {}),
    ...(input.target.remoteSessionId ? { remoteSessionId: input.target.remoteSessionId } : {}),
    sessionId,
  };
  let projectName: string | null;
  try {
    projectName = await input.resolveSessionProjectName(sessionTarget);
  } catch (error) {
    input.logger.warn(
      undefined,
      `[TCodeAgent] 查询会话所属项目名失败，命令不带项目名继续发送: commandType=${input.envelope.type}, sessionId=${sessionId}, error=${
        error instanceof Error ? error.message : String(error)
      }`,
      error,
    );
    return withoutContext;
  }

  const normalized =
    projectName === null ? undefined : normalizeCommandContextProjectName(projectName);
  return normalized === undefined
    ? withoutContext
    : { ...withoutContext, context: { projectName: normalized } };
}

/** 新建会话的目标是 payload 里预留后的会话 ID；其他命令的目标是信封上的会话 ID。 */
function resolveTargetSessionId(envelope: CommandEnvelope): string | undefined {
  if (envelope.type === "createSession") {
    return commandPayloadSchemas.createSession.parse(envelope.payload).sessionId;
  }
  return envelope.sessionId ?? undefined;
}
