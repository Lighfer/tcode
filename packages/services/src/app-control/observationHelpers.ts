import {
  SessionControlError,
  type AppOperationRef,
  type AppSessionRef,
  type OperationSnapshot,
} from "@tcode/session-control/contracts";
import type {
  CommandAck,
  CommandQueryTurn,
  ConversationSnapshot,
} from "@tcode/shared/tcode-protocol-v4";
import { tcodeProtocolErrorCodes, tcodeTurnStartedEventPayloadSchema } from "@tcode/shared";
import {
  TCODE_AGENT_RUNTIME_UNAVAILABLE_CODE,
  type ITCodeAgentService,
} from "#src/tcode-agent/tcodeAgent.js";

/** 只读已活跃 session；缺 runtime 是明确未知，不订阅或恢复历史。 */
export async function readAppLiveSummary(
  agent: ITCodeAgentService,
  session: AppSessionRef,
): Promise<
  { status: "unknown" | "idle" | "running" | "needs_attention"; executionId?: string } | undefined
> {
  const target = {
    workspacePath: session.workspacePath,
    workspaceIdentity: session.workspaceIdentity,
    sessionId: session.sessionId,
    runtimePolicy: "existing-only" as const,
  };
  try {
    const snapshot = await agent.readSession({
      ...target,
      messageLimit: 1,
      contentProfile: "index",
    });
    const turnId = snapshot.runtime.activeTurnId;
    const status =
      snapshot.projection.pendingPermissions.length > 0 ||
      snapshot.runtime.pendingRequestIds?.length > 0 ||
      snapshot.projection.status === "waiting"
        ? ("needs_attention" as const)
        : turnId || snapshot.projection.status === "running"
          ? ("running" as const)
          : snapshot.projection.status === "idle" || snapshot.projection.status === "completed"
            ? ("idle" as const)
            : ("unknown" as const);
    if (!turnId) return { status };
    for (const limit of [200, 1_000, 5_000]) {
      const events = await agent.readSessionEvents({ ...target, limit });
      const started = events.findLast(
        (event) =>
          event.sessionId === session.sessionId &&
          event.turnId === turnId &&
          event.type === "turn.started",
      );
      const payload = started
        ? tcodeTurnStartedEventPayloadSchema.safeParse(started.payload)
        : undefined;
      if (payload?.success && payload.data.foregroundExecutionId)
        return { status, executionId: payload.data.foregroundExecutionId };
      if (events.length < limit) break;
    }
    return { status };
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (
      code === TCODE_AGENT_RUNTIME_UNAVAILABLE_CODE ||
      code === tcodeProtocolErrorCodes.sessionUnavailable
    )
      return undefined;
    throw error;
  }
}

export function operationSnapshotFromFacts(
  operation: AppOperationRef,
  snapshot: ConversationSnapshot,
  ack?: CommandAck | "unknown",
  ownerTurn?: CommandQueryTurn,
): OperationSnapshot<AppSessionRef> {
  const base = { operation, epoch: snapshot.logEpoch, revision: snapshot.seq };
  const row = snapshot.rows.window.find(
    (item) => item.kind === "turnHeader" && item.sourceCommandId === operation.commandId,
  );
  // 尾窗滚出长回合 header 时，回退取 owner 在 commands/query 中返回的回合状态；尾窗行更新优先。
  const header = row?.kind === "turnHeader" ? { turnId: row.turnId, state: row.state } : ownerTurn;
  if (header && header.state !== "running") {
    return {
      ...base,
      status:
        header.state === "completedSuccess"
          ? "completed"
          : header.state === "completedInterrupted"
            ? "interrupted"
            : "failed",
    };
  }
  const work = snapshot.control.activeWorks.find(
    (item) => item.sourceCommandId === operation.commandId,
  );
  if (header || work) {
    const interaction = snapshot.pendingInteractions.find(
      (item) =>
        item.anchorRowId === null ||
        snapshot.rows.window.some(
          (candidate) =>
            candidate.rowId === item.anchorRowId && candidate.turnId === header?.turnId,
        ),
    );
    return {
      ...base,
      status: interaction ? "needs_attention" : "running",
      ...(work?.foregroundExecutionId ? { executionId: work.foregroundExecutionId } : {}),
      ...(interaction
        ? {
            attention: {
              kind:
                interaction.kind === "userInput" ? ("question" as const) : ("approval" as const),
            },
          }
        : {}),
    };
  }
  if (snapshot.queue.items.some((item) => item.sourceCommandId === operation.commandId))
    return { ...base, status: "queued" };
  if (snapshot.pendingCommands.some((item) => item.commandId === operation.commandId))
    return { ...base, status: "accepted" };
  if (ack && ack !== "unknown") {
    if (ack.status === "failed" || ack.status === "rejected" || ack.status === "stale")
      return { ...base, status: "failed", reason: ack.reasonCode };
    if (
      ack.result?.type === "inputAccepted" ||
      (ack.result?.type === "createSession" && ack.result.input)
    ) {
      const delivery =
        ack.result.type === "inputAccepted" ? ack.result.delivery : ack.result.input!.delivery;
      return { ...base, status: "unknown", reason: `No current execution facts for ${delivery}` };
    }
  }
  return { ...base, status: "unknown" };
}

export function assertObservationAvailable(error: unknown): asserts error is Error {
  if (error instanceof SessionControlError) throw error;
}
