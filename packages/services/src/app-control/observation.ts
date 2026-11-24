import { randomUUID } from "node:crypto";
import {
  SessionControlError,
  type AppOperationRef,
  type AppSessionRef,
  type OperationFeed,
  type OperationUpdate,
} from "@tcode/session-control/contracts";
import {
  TopicWireFrameAssembler,
  conversationTopic,
  conversationTopicFrameSchema,
  type ConversationSnapshot,
  type ConversationTopicFrame,
  type ConversationTopicWireCandidate,
} from "@tcode/shared/tcode-protocol-v4";
import { tcodeProtocolErrorCodes } from "@tcode/shared";
import {
  TCODE_AGENT_RUNTIME_UNAVAILABLE_CODE,
  type ITCodeAgentService,
} from "#src/tcode-agent/tcodeAgent.js";
import { withTrustedTCodeAgentV4Connection } from "#src/tcode-agent/tcodeAgentConnectionScope.js";
import {
  operationSnapshotFromFacts,
  readAppLiveSummary,
} from "#src/app-control/observationHelpers.js";

export { readAppLiveSummary, operationSnapshotFromFacts };

export interface AppConversationObservation {
  initial: ConversationSnapshot;
  takeCurrent(): { snapshot: ConversationSnapshot; invalidated?: string };
  updates: AsyncIterable<ConversationSnapshot | { invalidated: string }>;
  close(): Promise<void>;
}

/** 每个观察者使用独立 connectionId；先订阅 listener 再读 ACK，避免首帧丢失。 */
export async function observeAppConversation(
  agent: ITCodeAgentService,
  operation: AppOperationRef,
  signal: AbortSignal,
  connectionId: string,
): Promise<AppConversationObservation> {
  const target = {
    workspacePath: operation.session.workspacePath,
    workspaceIdentity: operation.session.workspaceIdentity,
    sessionId: operation.session.sessionId,
  };
  const connection = {
    connectionId: `${connectionId}:observe:${randomUUID()}`,
    clientMode: "desktop-continuous" as const,
  };
  const topic = conversationTopic(target.sessionId);
  const assembler = new TopicWireFrameAssembler(conversationTopicFrameSchema);
  let subscriptionId: string | undefined;
  let epoch: string | undefined;
  let snapshot: ConversationSnapshot | undefined;
  let closed = false;
  let invalidated: string | undefined;
  let pendingError: unknown;
  const buffered: ConversationTopicWireCandidate[] = [];
  let bufferedBytes = 0;
  const pending: Array<ConversationSnapshot | { invalidated: string }> = [];
  let pendingBytes = 0;
  const MAX_BUFFER_BYTES = 8 * 1024 * 1024;
  const MAX_PENDING_STATES = 64;
  let wake: (() => void) | undefined;
  let resolveInitial!: (value: ConversationSnapshot) => void;
  let rejectInitial!: (reason: unknown) => void;
  const initial = new Promise<ConversationSnapshot>((resolve, reject) => {
    resolveInitial = resolve;
    rejectInitial = reject;
  });
  void initial.catch(() => undefined);
  const push = (value: ConversationSnapshot | { invalidated: string }) => {
    const bytes = Buffer.byteLength(JSON.stringify(value));
    if (pending.length >= MAX_PENDING_STATES || pendingBytes + bytes > MAX_BUFFER_BYTES) {
      invalidate("Observation consumer buffer exceeded");
      return;
    }
    pending.push(value);
    pendingBytes += bytes;
    wake?.();
    wake = undefined;
  };
  const invalidate = (reason: string) => {
    if (invalidated || closed) return;
    invalidated = reason;
    pendingError = new SessionControlError("observation_invalid", reason);
    rejectInitial(pendingError);
    buffered.length = 0;
    bufferedBytes = 0;
    pending.length = 0;
    pendingBytes = 0;
    assembler.clear();
    push({ invalidated: reason });
  };
  const apply = (frame: ConversationTopicFrame) => {
    if (frame.payload.kind === "snapshot") {
      const next = frame.payload.snapshot;
      if (
        next.sessionId !== target.sessionId ||
        next.logEpoch !== epoch ||
        next.seq !== frame.toSeq
      )
        return invalidate("Observation identity changed");
      if (snapshot && next.seq <= snapshot.seq) return;
      snapshot = next;
      resolveInitial(next);
      push(next);
      return;
    }
    if (!snapshot || frame.fromSeq !== snapshot.seq || frame.toSeq <= frame.fromSeq)
      return invalidate("Observation sequence gap");
    let next = {
      ...snapshot,
      seq: frame.toSeq,
      rows: { ...snapshot.rows, window: [...snapshot.rows.window] },
    };
    for (const delta of frame.payload.deltas) {
      if (delta.op === "state.updated") next = { ...next, ...delta.patch };
      else if (delta.op === "row.appended" || delta.op === "row.upserted") {
        const index = next.rows.window.findIndex((row) => row.rowId === delta.row.rowId);
        if (index === -1) next.rows.window.push(delta.row);
        else next.rows.window[index] = delta.row;
      } else if (delta.op === "row.removed")
        next.rows.window = next.rows.window.filter((row) => row.rowId < delta.fromRowId);
    }
    snapshot = next;
    push(next);
  };
  const accept = (wire: ConversationTopicWireCandidate) => {
    if (closed || invalidated || wire.topic !== topic) return;
    if (!subscriptionId) {
      const bytes = Buffer.byteLength(JSON.stringify(wire));
      if (buffered.length >= 1024 || bufferedBytes + bytes > MAX_BUFFER_BYTES)
        return invalidate("Observation buffer exceeded");
      bufferedBytes += bytes;
      buffered.push(wire);
      return;
    }
    if (wire.subscriptionId !== subscriptionId) return;
    for (const event of assembler.accept(wire)) {
      if (event.kind === "fault") invalidate(event.fault.reasonCode);
      else apply(event.frame);
    }
  };
  const frames = agent.onDynamicConversationFrame(target)(accept);
  const restarted = agent.onAgentRuntimeRestarted((event) => {
    if (event.workspaceKey === (target.workspaceIdentity?.trim() || target.workspacePath))
      invalidate("Owner restarted");
  });
  const lifecycle = agent.onAgentRuntimeLifecycle?.((event) => {
    if (
      event.workspaceKey === (target.workspaceIdentity?.trim() || target.workspacePath) &&
      event.state === "unavailable"
    )
      invalidate("Owner disconnected");
  });
  let closePromise: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (closePromise) return closePromise;
    closed = true;
    frames.dispose();
    restarted.dispose();
    lifecycle?.dispose();
    assembler.clear();
    buffered.length = 0;
    bufferedBytes = 0;
    pending.length = 0;
    pendingBytes = 0;
    signal.removeEventListener("abort", abort);
    wake?.();
    wake = undefined;
    closePromise = subscriptionId
      ? agent
          .unsubscribeConversationV4(
            withTrustedTCodeAgentV4Connection(
              { ...target, subscriptionId, runtimePolicy: "existing-only" as const },
              connection,
            ),
          )
          .catch((error: unknown) => {
            const code = (error as { code?: unknown } | null)?.code;
            if (
              code !== TCODE_AGENT_RUNTIME_UNAVAILABLE_CODE &&
              code !== tcodeProtocolErrorCodes.sessionUnavailable
            )
              throw error;
          })
      : Promise.resolve();
    return closePromise;
  };
  const abort = () => {
    pendingError = new SessionControlError("cancelled", "Observation cancelled");
    rejectInitial(pendingError);
    frames.dispose();
    restarted.dispose();
    lifecycle?.dispose();
    wake?.();
    wake = undefined;
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (signal.aborted) throw new SessionControlError("cancelled", "Observation cancelled");
    const result = await agent.subscribeConversationV4(
      withTrustedTCodeAgentV4Connection(
        { ...target, visibility: "background" as const },
        connection,
      ),
    );
    subscriptionId = result.ack.subscriptionId;
    epoch = result.ack.logEpoch;
    if (signal.aborted) throw new SessionControlError("cancelled", "Observation cancelled");
    if (pendingError) throw pendingError;
    const earlyFrames = buffered.splice(0);
    bufferedBytes = 0;
    for (const wire of earlyFrames) accept(wire);
    const first = await initial;
    const index = pending.indexOf(first);
    if (index >= 0) pending.splice(0, index + 1);
    pendingBytes = pending.reduce(
      (bytes, value) => bytes + Buffer.byteLength(JSON.stringify(value)),
      0,
    );
    return {
      initial: first,
      takeCurrent() {
        const current = snapshot ?? first;
        pending.length = 0;
        pendingBytes = 0;
        return { snapshot: current, ...(invalidated ? { invalidated } : {}) };
      },
      updates: {
        async *[Symbol.asyncIterator]() {
          while (!closed && !signal.aborted) {
            const value = pending.shift();
            if (value) {
              pendingBytes -= Buffer.byteLength(JSON.stringify(value));
              yield value;
              if ("invalidated" in value) return;
            } else
              await new Promise<void>((resolve) => {
                wake = resolve;
              });
          }
        },
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function observeAppOperation(
  agent: ITCodeAgentService,
  operation: AppOperationRef,
  signal: AbortSignal,
  connectionId: string,
): Promise<OperationFeed<AppSessionRef>> {
  const feed = await observeAppConversation(agent, operation, signal, connectionId);
  try {
    const query = await agent.queryConversationCommandsV4(
      withTrustedTCodeAgentV4Connection(
        {
          workspacePath: operation.session.workspacePath,
          workspaceIdentity: operation.session.workspaceIdentity,
          commands: [
            { sessionId: operation.session.sessionId, commandId: operation.commandId },
            { sessionId: null, commandId: operation.commandId },
          ],
        },
        { connectionId, clientMode: "desktop-continuous" },
      ),
    );
    const sessionItem = query.results.find(
      (item) =>
        item.key.sessionId === operation.session.sessionId &&
        item.key.commandId === operation.commandId,
    );
    const sessionResult = sessionItem?.result;
    const ownerTurn = sessionItem?.turn;
    const globalResult = query.results.find(
      (item) => item.key.sessionId === null && item.key.commandId === operation.commandId,
    )?.result;
    const ack =
      sessionResult && sessionResult !== "unknown"
        ? sessionResult
        : globalResult &&
            globalResult !== "unknown" &&
            globalResult.result?.type === "createSession" &&
            globalResult.result.sessionId === operation.session.sessionId
          ? globalResult
          : undefined;
    const baseline = feed.takeCurrent();
    const initial = operationSnapshotFromFacts(operation, baseline.snapshot, ack, ownerTurn);
    return {
      initial: baseline.invalidated
        ? { ...initial, status: "unknown", reason: baseline.invalidated }
        : initial,
      updates: {
        async *[Symbol.asyncIterator](): AsyncGenerator<OperationUpdate<AppSessionRef>> {
          for await (const next of feed.updates) {
            yield "invalidated" in next
              ? { type: "invalidated", operation, reason: next.invalidated }
              : {
                  type: "snapshot",
                  snapshot: operationSnapshotFromFacts(operation, next, ack, ownerTurn),
                };
          }
        },
      },
      close: feed.close,
    };
  } catch (error) {
    await feed.close();
    throw error;
  }
}
