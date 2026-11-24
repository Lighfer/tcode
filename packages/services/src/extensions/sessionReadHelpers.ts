import type { IDisposable } from "@tcode/rpc";
import type { AppSessionRef } from "@tcode/session-control/contracts";
import {
  ExtensionError,
  SESSION_EVENT_MAX_BYTES,
  SESSION_MIRROR_MAX_BYTES,
  isExtensionAnswerableInteraction,
  isExtensionError,
  type SessionConversationEvent,
  type SessionInteractionsEvent,
  type SessionListEvent,
  type SessionReadRowsInput,
  type SessionReadRowsResult,
  type SessionRowsEvent,
  type SessionTargetInput,
} from "@tcode/shared/extension-host";
import {
  TopicWireFrameAssembler,
  applyConversationDeltas,
  type ConversationRow,
  type ConversationSnapshot,
  type ConversationTopicFrame,
} from "@tcode/shared/tcode-protocol-v4";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { ITCodeAgentService, TCodeAgentWorkspaceTarget } from "#src/tcode-agent/tcodeAgent.js";
import type { TCodeAgentConnectionScope } from "#src/tcode-agent/tcodeAgentConnectionScope.js";
import type {
  CapabilityCallContext,
  CapabilitySubscription,
} from "#src/extensions/capabilityTypes.js";
import type { ExtensionTaskRowsSource } from "#src/extensions/sessionListPump.js";
import type { SessionsBackend } from "#src/extensions/sessionsBackend.js";

export interface SessionReadsDeps {
  agent: ITCodeAgentService | undefined;
  sessions: SessionsBackend;
  taskRows: ExtensionTaskRowsSource | undefined;
  localSourceServerId(): string | undefined;
  currentGen(): number | null;
  controlScope?(pluginId: string, session: AppSessionRef): Promise<void>;
  logger: Pick<ServiceLogger, "debug" | "info" | "warn">;
}

export interface SessionInteractionsRead {
  target: TCodeAgentWorkspaceTarget & { sessionId: string };
  event: SessionInteractionsEvent;
}

export interface SessionReads {
  readRows(
    call: CapabilityCallContext,
    input: SessionReadRowsInput,
  ): Promise<SessionReadRowsResult>;
  onDidChangeList(call: CapabilityCallContext): CapabilitySubscription<SessionListEvent>;
  onDidChangeConversation(
    call: CapabilityCallContext,
    input: SessionTargetInput,
  ): CapabilitySubscription<SessionConversationEvent>;
  onDidChangeRows(
    call: CapabilityCallContext,
    input: SessionTargetInput,
  ): CapabilitySubscription<SessionRowsEvent>;
  onDidChangeInteractions(
    call: CapabilityCallContext,
    input: SessionTargetInput,
  ): CapabilitySubscription<SessionInteractionsEvent>;
  readInteractions(
    call: CapabilityCallContext,
    sessionId: string,
  ): Promise<SessionInteractionsRead>;
  detach(): void;
  dispose(): void;
}

export type SessionReadTarget = TCodeAgentWorkspaceTarget & { sessionId: string };

export interface SessionReadRegistration {
  pluginId: string;
  sessionId: string;
  kind: "rows" | "conversation" | "interactions";
  oneShot?: boolean;
  listener: (event: never) => void;
  fail: (error: ExtensionError) => void;
  mirror: SessionReadMirror | null;
  disposed: boolean;
}

export interface SessionReadMirror {
  key: string;
  target: SessionReadTarget;
  topic: string;
  assembler: TopicWireFrameAssembler<ConversationTopicFrame>;
  registrations: Set<SessionReadRegistration>;
  attempt: number;
  phase: "subscribing" | "live" | "resyncing" | "detached" | "closed";
  subscriptionId: string | null;
  snapshot: ConversationSnapshot | null;
  rowBytes: Map<number, number>;
  totalBytes: number;
  stateKey: string | null;
  interactionsKey: string | null;
  lifecycleRevision: number;
}

export interface SessionReadConnection {
  gen: number;
  scope: TCodeAgentConnectionScope;
  ready: Promise<void>;
  workspaces: Map<string, IDisposable[]>;
  runtime: IDisposable[];
}

export const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
export const workspaceKeyOf = (target: TCodeAgentWorkspaceTarget) =>
  target.workspaceIdentity?.trim() || target.workspacePath;
export const describeSessionReadError = (error: unknown) =>
  isExtensionError(error)
    ? error.code
    : (((error as { code?: unknown } | null)?.code as string | undefined) ??
      (error instanceof Error ? error.name : typeof error));

export const mirrorResetEvent = (snapshot: ConversationSnapshot): SessionRowsEvent => ({
  kind: "reset",
  logEpoch: snapshot.logEpoch,
  revision: snapshot.revision,
  rows: snapshot.rows.window,
});

export const mirrorStateOf = (
  mirror: SessionReadMirror,
  snapshot: ConversationSnapshot,
): SessionConversationEvent => ({
  sessionId: mirror.target.sessionId,
  logEpoch: snapshot.logEpoch,
  revision: snapshot.revision,
  phase: snapshot.control.phase,
});

export const mirrorInteractionsOf = (
  mirror: SessionReadMirror,
  snapshot: ConversationSnapshot,
): SessionInteractionsEvent => ({
  sessionId: mirror.target.sessionId,
  logEpoch: snapshot.logEpoch,
  revision: snapshot.revision,
  mode: snapshot.config.mode,
  interactions: snapshot.pendingInteractions.filter((interaction) =>
    isExtensionAnswerableInteraction(interaction.kind),
  ),
});

export function deliverMirrorKind(
  mirror: SessionReadMirror,
  kind: SessionReadRegistration["kind"],
  event: unknown,
  only?: SessionReadRegistration,
) {
  for (const registration of only ? [only] : mirror.registrations) {
    if (registration.kind !== kind || registration.disposed) continue;
    (registration.listener as (event: unknown) => void)(event);
  }
}

export function deliverMirrorRows(
  logger: Pick<ServiceLogger, "debug">,
  mirror: SessionReadMirror,
  event: SessionRowsEvent,
  only?: SessionReadRegistration,
) {
  const sized =
    jsonBytes(event) > SESSION_EVENT_MAX_BYTES
      ? { kind: "stale" as const, logEpoch: event.logEpoch, revision: event.revision }
      : event;
  deliverMirrorKind(mirror, "rows", sized, only);
  logger.debug(
    undefined,
    `session rows ${sized.kind} session=${mirror.target.sessionId} rows=${sized.kind === "reset" ? sized.rows.length : sized.kind === "rows" ? sized.upserted.length : 0}`,
  );
}

export function publishMirrorState(mirror: SessionReadMirror, snapshot: ConversationSnapshot) {
  const state = mirrorStateOf(mirror, snapshot);
  const key = `${state.logEpoch}\0${state.revision}\0${state.phase}`;
  if (key !== mirror.stateKey) {
    mirror.stateKey = key;
    deliverMirrorKind(mirror, "conversation", state);
  }
  const interactions = mirrorInteractionsOf(mirror, snapshot);
  const interactionsKey = JSON.stringify([interactions.mode, interactions.interactions]);
  if (interactionsKey === mirror.interactionsKey) return;
  mirror.interactionsKey = interactionsKey;
  deliverMirrorKind(mirror, "interactions", interactions);
}

function fitMirrorBudget(
  logger: Pick<ServiceLogger, "debug">,
  mirror: SessionReadMirror,
  snapshot: ConversationSnapshot,
  changed?: Set<number>,
) {
  if (!changed) {
    mirror.rowBytes.clear();
    mirror.totalBytes = 0;
  }
  for (const row of snapshot.rows.window) {
    if (changed && !changed.has(row.rowId)) continue;
    const bytes = jsonBytes(row);
    mirror.totalBytes += bytes - (mirror.rowBytes.get(row.rowId) ?? 0);
    mirror.rowBytes.set(row.rowId, bytes);
  }
  let drop = 0;
  const window = snapshot.rows.window;
  while (mirror.totalBytes > SESSION_MIRROR_MAX_BYTES && drop < window.length - 1) {
    const row = window[drop]!;
    mirror.totalBytes -= mirror.rowBytes.get(row.rowId) ?? 0;
    mirror.rowBytes.delete(row.rowId);
    drop += 1;
  }
  if (drop === 0) return snapshot;
  logger.debug(undefined, `session mirror trimmed session=${mirror.target.sessionId} rows=${drop}`);
  return { ...snapshot, rows: { ...snapshot.rows, window: window.slice(drop) } };
}

export function applyMirrorFrame(
  logger: Pick<ServiceLogger, "debug">,
  mirror: SessionReadMirror,
  frame: ConversationTopicFrame,
  onGap: (mirror: SessionReadMirror, reason: string) => void,
) {
  if (frame.payload.kind === "snapshot") {
    const next = frame.payload.snapshot;
    if (next.sessionId !== mirror.target.sessionId) return;
    mirror.subscriptionId ??= frame.subscriptionId;
    mirror.phase = "live";
    const snapshot = fitMirrorBudget(logger, mirror, next);
    mirror.snapshot = snapshot;
    deliverMirrorRows(logger, mirror, mirrorResetEvent(snapshot));
    publishMirrorState(mirror, snapshot);
    return;
  }
  const current = mirror.snapshot;
  if (mirror.phase !== "live" || !current) return;
  if (frame.fromSeq !== current.seq || frame.toSeq <= frame.fromSeq) {
    onGap(mirror, "sequence gap");
    return;
  }
  const changed = new Set<number>();
  let removed = false;
  for (const delta of frame.payload.deltas) {
    if (delta.op === "row.appended" || delta.op === "row.upserted") changed.add(delta.row.rowId);
    else if (delta.op === "row.delta") changed.add(delta.rowId);
    else if (delta.op === "row.removed") removed = true;
  }
  const applied = { ...applyConversationDeltas(current, frame.payload.deltas), seq: frame.toSeq };
  const snapshot = fitMirrorBudget(logger, mirror, applied, removed ? undefined : changed);
  mirror.snapshot = snapshot;
  if (removed) {
    deliverMirrorRows(logger, mirror, mirrorResetEvent(snapshot));
  } else if (changed.size > 0) {
    const upserted: ConversationRow[] = snapshot.rows.window.filter((row) =>
      changed.has(row.rowId),
    );
    if (upserted.length > 0)
      deliverMirrorRows(logger, mirror, {
        kind: "rows",
        logEpoch: snapshot.logEpoch,
        revision: snapshot.revision,
        upserted,
      });
  }
  publishMirrorState(mirror, snapshot);
}
