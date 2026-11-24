import { createHash } from "node:crypto";
import { resolve } from "node:path";
import {
  createRootTraceContext,
  SessionEventType,
  type MessageWithParts,
  type SessionId,
  type SessionInfo,
  type SessionStorePort,
  type TraceContext,
  type TraceId,
} from "@tcode/contracts";
import {
  SessionControlError,
  type CliScope,
  type CliSessionRef,
  type CliTrustedContext,
  type SessionSummary,
} from "@tcode/session-control/contracts";
import type { TCodeApp } from "../app/types.js";
import {
  isTranscriptVisibleMessage,
  projectActiveSessionMessages,
} from "../active-transcript/index.js";
import type { CliOperationObservations } from "./observation.js";

export const DEFAULT_PAGE_SIZE = 50;
// 读本机会话库的列表只扫描有界窗口，避免一次把全部历史会话行解码进内存。
export const MAX_LISTED_SESSIONS = 2000;
export const CLOSE_REASON = "CLI session control owner closed";
export const ROOT_ACTIONS = [
  "readSession",
  "sendToSession",
  "waitSessions",
  "interruptSession",
  "renameSession",
  "forkSession",
] as const;

export type Root = {
  app: TCodeApp;
  owned: boolean;
  verified: boolean;
  signal: AbortController;
  unsubscribe: () => void;
  completions: Set<Promise<unknown>>;
  prepared: boolean;
  failure?: string;
  preparation?: Promise<void>;
};

export type RequestReceipt = { fingerprint: string; result: Promise<unknown> };

export function scopeKey(scope: CliScope): string {
  return scope.workspaceIdentity?.trim() || resolve(scope.workspacePath);
}

export function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function pageOffset(cursor?: string): number {
  if (cursor === undefined) return 0;
  if (!/^offset:(0|[1-9][0-9]*)$/.test(cursor))
    throw new SessionControlError("invalid_input", "Invalid page cursor");
  const offset = Number(cursor.slice("offset:".length));
  if (!Number.isSafeInteger(offset))
    throw new SessionControlError("invalid_input", "Invalid page cursor");
  return offset;
}

export function page<T>(
  items: T[],
  cursor?: string,
  limit = DEFAULT_PAGE_SIZE,
): { items: T[]; nextCursor?: string } {
  const offset = pageOffset(cursor);
  return {
    items: items.slice(offset, offset + limit),
    ...(offset + limit < items.length ? { nextCursor: `offset:${offset + limit}` } : {}),
  };
}

export function commandIdFor(ctx: CliTrustedContext, requestId: string): string {
  return `cli-control-${digest([ctx.callerId, ctx.rootSession, requestId])}`;
}

export function traceFor(
  roots: ReadonlyMap<string, Root>,
  ctx: CliTrustedContext,
  sessionId: SessionId,
): TraceContext {
  return createRootTraceContext({
    traceId: (ctx.traceId ?? roots.get(ctx.rootSession.sessionId)!.app.traceId) as TraceId,
    sessionId,
  });
}

export function trackCompletion(root: Root, completion: Promise<unknown>): void {
  root.completions.add(completion);
  void completion.then(
    () => root.completions.delete(completion),
    () => root.completions.delete(completion),
  );
}

// 本机会话库中的任意会话：只读持久事实，不恢复 runtime，也不认领 owner。
export function storedRef(stored: SessionInfo): CliSessionRef {
  return {
    kind: "cli",
    workspacePath: stored.directory,
    ...(stored.workspaceID ? { workspaceIdentity: stored.workspaceID } : {}),
    sessionId: stored.id,
  };
}

// 其他会话只有持久事实：状态未知，只宣称可读，不宣称可写。
export function storedSummary(stored: SessionInfo): SessionSummary<CliSessionRef> {
  return {
    session: storedRef(stored),
    title: stored.title,
    status: "unknown",
    availableActions: ["readSession"],
    updatedAt: new Date(stored.time.updated).toISOString(),
  };
}

export async function readVisibleMessages(
  sessionStore: SessionStorePort,
  roots: ReadonlyMap<string, Root>,
  stored: SessionInfo,
): Promise<MessageWithParts[]> {
  const messages = await sessionStore.messages({ sessionID: stored.id });
  const live = roots.get(stored.id);
  const rewindEvents = live
    ? (await live.app.runtime.getSessionEventStore().getEvents(stored.id)).filter(
        (event) => event.type === SessionEventType.RewindTriggered,
      )
    : [];
  return projectActiveSessionMessages(messages, stored, rewindEvents).filter(
    isTranscriptVisibleMessage,
  );
}

export async function buildRootSummary(input: {
  observations: CliOperationObservations;
  ref: (sessionId: string) => CliSessionRef;
  root: Root;
  sessionStore: SessionStorePort;
}): Promise<SessionSummary<CliSessionRef>> {
  const { root, sessionStore, observations, ref } = input;
  const stored = await sessionStore.getSession(root.app.sessionId);
  const executionId = root.app.runtime.getActiveForegroundExecutionId();
  return {
    session: ref(root.app.sessionId),
    title: stored?.title ?? "New session",
    status:
      observations.statusForSession(root.app.sessionId) ??
      (root.app.runtime.hasActiveOrQueuedTurnWork() ? "running" : "idle"),
    availableActions: root.failure ? ["readSession"] : root.verified ? [...ROOT_ACTIONS] : [],
    ...(stored ? { updatedAt: new Date(stored.time.updated).toISOString() } : {}),
    ...(executionId ? { executionId } : {}),
  };
}

export async function closeOwnedRoot(root: Root): Promise<void> {
  if (!root.owned) return;
  root.app.runtime.beginShutdown();
  root.signal.abort(new Error(CLOSE_REASON));
  root.app.runtime.stopActiveForegroundExecution({ reason: CLOSE_REASON });
  // 一个清理步骤失败不能跳过 App 资源释放；所有失败由 close 汇总报告。
  const results = await Promise.allSettled([
    root.app.clearQueueItems(),
    root.app.runtime.cancelRunningRuntimeBackgroundTasks({ reason: "subagent_cancelled" }),
    Promise.allSettled(root.completions),
  ]);
  results.push(...(await Promise.allSettled([root.app.close?.()])));
  const errors = results
    .filter((result): result is PromiseRejectedResult => result.status === "rejected")
    .map((result) => result.reason);
  if (errors.length) throw new AggregateError(errors, "CLI root cleanup failed");
}
