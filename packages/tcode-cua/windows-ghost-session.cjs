"use strict";

const WINDOWS_GHOST_SESSION_PROTOCOL = "tcode-ghost-session/v1";
const CONTROL_PROTOCOL = "zcode-cua-windows-dev/v1";
const TERMINATION_REASONS = ["completed", "cancelled", "failed", "session-closed"];
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const identifier = (value) =>
  typeof value === "string" && value.length > 0 && value.length <= 255 && !value.includes("\0");
const exactKeys = (value, allowed) => Object.keys(value).every((key) => allowed.includes(key));

/** 继承IPC只接受原会话事实及独立资源退役事实，不接受任意native方法。 */
function parseWindowsGhostSessionEvent(value) {
  if (
    !isRecord(value) ||
    !identifier(value.sessionId) ||
    !identifier(value.eventId) ||
    !Number.isSafeInteger(value.sequenceNumber) ||
    value.sequenceNumber < 0
  )
    return undefined;
  const common = ["kind", "sessionId", "eventId", "sequenceNumber"];
  if (value.kind === "session-closed" || value.kind === "runtime-retired")
    return exactKeys(value, common) ? { ...value } : undefined;
  if (value.kind !== "turn-started" && value.kind !== "turn-ended") return undefined;
  if (!identifier(value.turnId)) return undefined;
  const allowed = [...common, "turnId", ...(value.kind === "turn-ended" ? ["outcome"] : [])];
  if (!exactKeys(value, allowed)) return undefined;
  if (value.kind === "turn-ended" && !["completed", "failed"].includes(value.outcome))
    return undefined;
  return { ...value };
}

/** 回执只保留原始事件的结束原因；该元数据不参与Mac PiP二值展示策略。 */
function parseMetadata(value) {
  if (value === undefined) return {};
  if (
    !isRecord(value) ||
    !exactKeys(value, [
      "terminationReason",
      "runtimeIncarnationId",
      "bindCurrentRuntime",
      "bindingRevision",
    ]) ||
    (value.terminationReason !== undefined &&
      !TERMINATION_REASONS.includes(value.terminationReason))
  )
    return undefined;
  const binding = ["runtimeIncarnationId", "bindCurrentRuntime", "bindingRevision"].some(
    (key) => value[key] !== undefined,
  );
  if (
    binding &&
    (!identifier(value.runtimeIncarnationId) ||
      value.bindCurrentRuntime !== true ||
      !Number.isSafeInteger(value.bindingRevision) ||
      value.bindingRevision < 1)
  )
    return undefined;
  return {
    ...(value.terminationReason === undefined
      ? {}
      : { terminationReason: value.terminationReason }),
    ...(binding
      ? {
          runtimeIncarnationId: value.runtimeIncarnationId,
          bindCurrentRuntime: true,
          bindingRevision: value.bindingRevision,
        }
      : {}),
  };
}

function parseWindowsGhostSessionRequest(value) {
  if (
    !isRecord(value) ||
    !exactKeys(value, [
      "protocol",
      "type",
      "ghostProtocol",
      "requestId",
      "generation",
      "event",
      "metadata",
    ])
  )
    return undefined;
  if (
    value.protocol !== CONTROL_PROTOCOL ||
    value.type !== "ghost_session_event" ||
    value.ghostProtocol !== WINDOWS_GHOST_SESSION_PROTOCOL ||
    !identifier(value.requestId) ||
    !Number.isSafeInteger(value.generation) ||
    value.generation < 1
  )
    return undefined;
  const event = parseWindowsGhostSessionEvent(value.event);
  const metadata = parseMetadata(value.metadata);
  return event && metadata && (event.kind !== "runtime-retired" || metadata.bindCurrentRuntime)
    ? { ...value, event, metadata }
    : undefined;
}

function parseWindowsGhostSessionReply(value) {
  if (
    !isRecord(value) ||
    !exactKeys(value, [
      "protocol",
      "type",
      "ghostProtocol",
      "requestId",
      "generation",
      "pid",
      "applied",
      "reason",
      "terminationReason",
    ])
  )
    return undefined;
  if (
    value.protocol !== CONTROL_PROTOCOL ||
    value.type !== "ghost_session_event_result" ||
    value.ghostProtocol !== WINDOWS_GHOST_SESSION_PROTOCOL ||
    !identifier(value.requestId) ||
    !Number.isSafeInteger(value.generation) ||
    value.generation < 1 ||
    !Number.isSafeInteger(value.pid) ||
    value.pid < 1 ||
    typeof value.applied !== "boolean" ||
    !identifier(value.reason)
  )
    return undefined;
  if (
    value.terminationReason !== undefined &&
    !TERMINATION_REASONS.includes(value.terminationReason)
  )
    return undefined;
  return { ...value };
}

/** Windows没有PiP展示；同一协调器仍拥有session状态，展示回调不得调用pip原生能力。 */
const windowsGhostOnlyPresentationEffects = Object.freeze({
  focusChanged() {},
  turnStarted() {},
  turnEnded() {},
  sessionClosed() {},
  captureAccepted() {},
});

/** 仅由已继承的父子IPC注册；没有任何公开broker方法或本地监听端口。 */
function createWindowsGhostSessionHandler(options) {
  return (message) => {
    const request = parseWindowsGhostSessionRequest(message);
    if (!request) return false;
    let result;
    if (options.isStopping()) result = { applied: false, reason: "helper-stopping" };
    else {
      try {
        result = options.applyEvent(request.event, request.metadata);
      } catch {
        result = { applied: false, reason: "event-rejected" };
      }
    }
    options.send({
      protocol: CONTROL_PROTOCOL,
      type: "ghost_session_event_result",
      ghostProtocol: WINDOWS_GHOST_SESSION_PROTOCOL,
      requestId: request.requestId,
      generation: request.generation,
      pid: options.pid,
      applied: result?.applied === true,
      reason: typeof result?.reason === "string" ? result.reason : "event-rejected",
      ...(request.metadata.terminationReason
        ? { terminationReason: request.metadata.terminationReason }
        : {}),
    });
    return true;
  };
}

module.exports = {
  WINDOWS_GHOST_SESSION_PROTOCOL,
  parseWindowsGhostSessionEvent,
  parseWindowsGhostSessionRequest,
  parseWindowsGhostSessionReply,
  createWindowsGhostSessionHandler,
  windowsGhostOnlyPresentationEffects,
};
