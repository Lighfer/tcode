import type { TCodeSessionStateSnapshot } from "@tcode/shared";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { repairImportedClaudeSessionSnapshot } from "#src/session/claude-native/importedClaudeHistoryRepair.js";
import type { ITCodeAgentService } from "#src/tcode-agent/tcodeAgent.js";
import type {
  TCodeSessionReadParams,
  TCodeSessionResumeParams,
} from "#src/tcode-session/tcodeSession.js";

const logger = createServiceLogger("tcode-session-service");

export async function repairEmptyImportedClaudeSessionSnapshot(params: {
  agentService: ITCodeAgentService;
  snapshot: TCodeSessionStateSnapshot;
  target: TCodeSessionResumeParams | TCodeSessionReadParams;
}): Promise<TCodeSessionStateSnapshot> {
  const repaired = await repairImportedClaudeSessionSnapshot({
    snapshot: params.snapshot,
    target: {
      workspacePath: params.target.workspacePath,
      workspaceIdentity: params.target.workspaceIdentity,
      taskId: params.target.sessionId,
      ...("mcpServers" in params.target && params.target.mcpServers
        ? { mcpServers: params.target.mcpServers }
        : {}),
    },
    createSession: (input) => params.agentService.createSession(input),
    onRepair: (history) => {
      logger.warn(
        undefined,
        `[tcode-session-service] Claude 导入 session 历史异常，按 ${history.source} 回填 taskId=${params.target.sessionId}`,
      );
    },
  });
  return repaired ?? params.snapshot;
}
