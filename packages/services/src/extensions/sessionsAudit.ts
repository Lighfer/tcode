import type { ExtensionAuditEntry } from "@tcode/shared/extension-host";

interface SessionRefLike {
  sourceServerId?: unknown;
  sessionId?: unknown;
  project?: { projectId?: unknown } | undefined;
}

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

function resultCode(result: unknown): string | undefined {
  const value = record(result);
  const state = text(value.status) ?? text(value.creation) ?? text(value.admission);
  return state === "rejected" || state === "unknown" ? `result.${state}` : undefined;
}

const NOOP_RESULT_CAPABILITIES = new Set([
  "sessions.resolveInteraction",
  "sessions.setPermissionMode",
]);

function noopCode(capability: string, result: unknown): string | undefined {
  if (!NOOP_RESULT_CAPABILITIES.has(capability)) return undefined;
  const state = text(record(result).status);
  return state === "stale" || state === "unchanged" ? `result.${state}` : undefined;
}

export function buildSessionWriteAudit(options: {
  pluginId: string;
  gen: number;
  capability: string;
  sourceServerId: string;
  input: unknown;
  result?: unknown;
  errorCode?: string;
  details?: { interactionKind?: "permission" | "userInput"; choice?: string; mode?: string };
  durationMs: number;
}): Omit<ExtensionAuditEntry, "v" | "ts"> {
  const input = record(options.input);
  const result = record(options.result);
  const session = (record(input.session) as SessionRefLike) ?? {};
  const resultSession = record(result.session) as SessionRefLike;
  const operation = record(result.operation);
  const sessionId =
    text(input.sessionId) ?? text(session.sessionId) ?? text(resultSession.sessionId);
  const projectId =
    text(record(input.project).projectId) ??
    text(record(session.project).projectId) ??
    text(record(resultSession.project).projectId);
  const prompt = typeof input.prompt === "string" ? input.prompt : undefined;
  const errorCode = options.errorCode ?? resultCode(options.result);
  const noop = errorCode ? undefined : noopCode(options.capability, options.result);
  const mode = options.details?.mode ?? text(input.mode);
  return {
    gen: options.gen,
    pluginId: options.pluginId,
    capability: options.capability,
    grant: "sessions.write",
    ...(text(input.requestId) ? { requestId: text(input.requestId) } : {}),
    ...(text(operation.commandId) ? { commandId: text(operation.commandId) } : {}),
    target: {
      sourceServerId: text(session.sourceServerId) ?? options.sourceServerId,
      ...(sessionId ? { sessionId } : {}),
      ...(projectId ? { projectId } : {}),
    },
    outcome: errorCode ? "error" : "ok",
    ...(errorCode ? { errorCode } : noop ? { errorCode: noop } : {}),
    ...(prompt !== undefined ? { promptChars: prompt.length } : {}),
    ...(options.details?.interactionKind
      ? { interactionKind: options.details.interactionKind }
      : {}),
    ...(options.details?.choice ? { choice: options.details.choice } : {}),
    ...(mode ? { mode } : {}),
    durationMs: Math.max(0, Math.round(options.durationMs)),
  };
}
