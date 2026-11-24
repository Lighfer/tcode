import { isAuxiliarySessionKind, resolveWorkspaceKey, TCODE_AGENT_PROVIDER } from "@tcode/shared";
import type { TaskIndexRepo } from "#src/session/taskIndexRepo.js";
import type { ITCodeAgentService, TCodeAgentWorkspaceTarget } from "#src/tcode-agent/tcodeAgent.js";
import { resolveSessionOwnershipWorkspace } from "#src/tcode-agent/sessionOwnershipWorkspace.js";

const IDENTITY_QUERY_BATCH_SIZE = 64;

/** 旧版本曾把冷恢复的辅助会话写入主列表；只清理权威身份确认的索引，不删除 Agent 转录。 */
export async function repairSubagentTaskIndex(params: {
  target: TCodeAgentWorkspaceTarget;
  visibleSessionIds: ReadonlySet<string>;
  agentService: Pick<ITCodeAgentService, "listSessions">;
  taskIndexRepo: Pick<TaskIndexRepo, "listTaskMetas" | "updateTaskState">;
  isCurrent: () => boolean;
  onRemoved: () => void;
}): Promise<void> {
  const { target, taskIndexRepo, agentService, isCurrent } = params;
  const rows = await taskIndexRepo.listTaskMetas({ ...target, provider: TCODE_AGENT_PROVIDER });
  const ids = rows
    .filter((row) => !params.visibleSessionIds.has(row.taskId))
    .map((row) => row.taskId);
  for (let offset = 0; offset < ids.length; offset += IDENTITY_QUERY_BATCH_SIZE) {
    if (!isCurrent()) return;
    const batch = ids.slice(offset, offset + IDENTITY_QUERY_BATCH_SIZE);
    const sessions = await agentService.listSessions({
      ...target,
      sessionIds: batch,
      includeArchived: true,
      runtimePolicy: "existing-only",
    });
    // 旧 Agent 不支持参数时直接失败；缺失记录、跨身份结果和已失效订阅均不能推断为可删除。
    for (const session of sessions) {
      if (!isCurrent()) return;
      if (
        !isAuxiliarySessionKind(session.sessionKind) ||
        !batch.includes(session.sessionId) ||
        resolveWorkspaceKey(resolveSessionOwnershipWorkspace(session.workspace)) !==
          resolveWorkspaceKey(target)
      )
        continue;
      await taskIndexRepo.updateTaskState({
        ...target,
        taskId: session.sessionId,
        patch: { deleted: true },
      });
      if (isCurrent()) params.onRemoved();
    }
  }
}
