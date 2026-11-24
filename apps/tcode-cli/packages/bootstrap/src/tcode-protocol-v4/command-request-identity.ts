import { createHash } from "node:crypto";
import type { CommandEnvelope } from "@tcode/shared/tcode-protocol-v4";

const APP_CONTROL_COMMAND_PREFIX = "app-control-";

// Host 每次派发 createSession 时按当时的项目 roots 和灰度开关补入，不属于调用者请求身份。
const HOST_DERIVED_CREATE_SESSION_FIELDS = new Set([
  "additionalDirectories",
  "dynamicWorkflowEnabled",
  "dynamicWorkflowMode",
  "offPeakToolEnabled",
]);

/** 为 app-control 外部命令计算稳定请求身份摘要，用于识别同 commandId 跨负载冲突重试。 */
export function computeCommandRequestIdentity(envelope: CommandEnvelope): string | undefined {
  if (!envelope.commandId.startsWith(APP_CONTROL_COMMAND_PREFIX)) return undefined;
  let payload = envelope.payload;
  if (envelope.type === "createSession" && payload && typeof payload === "object") {
    payload = Object.fromEntries(
      Object.entries(payload).filter(([name]) => !HOST_DERIVED_CREATE_SESSION_FIELDS.has(name)),
    );
  }
  if (payload && typeof payload === "object" && "source" in payload) {
    const source = payload.source;
    if (source && typeof source === "object" && "kind" in source && source.kind === "session") {
      // 来源标题可能在重试前自动更新；只排除展示标题，保留来源身份且不改已接纳的来源事实。
      const { title: _title, ...identity } = source as Record<string, unknown>;
      payload = { ...payload, source: identity };
    }
  }
  if (payload && typeof payload === "object" && "modelExecution" in payload) {
    const execution = payload.modelExecution;
    if (execution && typeof execution === "object") {
      const { requestAuth: _requestAuth, ...policy } = execution as Record<string, unknown>;
      payload = { ...payload, modelExecution: policy };
    }
  }
  const content = JSON.stringify(
    [envelope.clientId, envelope.type, payload],
    (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([left], [right]) => left.localeCompare(right)),
          )
        : value,
  );
  return createHash("sha256").update(content).digest("hex");
}
