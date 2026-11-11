import type { ModelSessionIdentity } from "@tcode/contracts";
import { isHubManagedProviderId } from "@tcode/provider";

/** 会话 ID：用户在界面看到的根会话 ID。 */
const MODEL_SESSION_ID_HEADER = "X-TCode-Session-Id";
/** 会话所属项目名，`encodeURIComponent` 编码；会话没有项目时不带。 */
const MODEL_PROJECT_HEADER = "X-TCode-Project";

const ATTRIBUTION_HEADER_NAMES = new Set(
  [MODEL_SESSION_ID_HEADER, MODEL_PROJECT_HEADER].map((name) => name.toLowerCase()),
);

/**
 * 为 Hub 受管模型服务的请求写入会话与项目归属头，供管理员的模型网关识别请求属于哪个会话和项目。
 *
 * - 非 Hub 受管服务商：原样返回静态头，不读取归属，也不改动其中的同名头。
 * - Hub 受管服务商：先移除静态头里同名（不区分大小写）的头，再按归属写入。
 *   没有归属（不属于任何会话的请求）或会话没有项目时，对应的头不出现，静态头也无法冒充。
 *
 * 返回 undefined 表示最终没有任何请求头，调用方据此省略 headers 字段。
 * 规则见 packages/provider/model-request-identity.spec.md。
 */
export function withModelSessionIdentityHeaders(input: {
  providerId: string;
  headers: Readonly<Record<string, string>> | undefined;
  sessionIdentity: ModelSessionIdentity | undefined;
}): Record<string, string> | undefined {
  if (!isHubManagedProviderId(input.providerId)) return input.headers;

  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    if (!ATTRIBUTION_HEADER_NAMES.has(name.toLowerCase())) headers[name] = value;
  }

  const identity = input.sessionIdentity;
  if (identity) {
    headers[MODEL_SESSION_ID_HEADER] = identity.sessionId;
    if (identity.projectName) {
      // 项目名来自跨进程协议字段，可能含孤立代理项；encodeURIComponent 遇到它会抛 URIError，
      // 先规整为合法 UTF-16，避免一个异常名称让整个模型请求失败。
      headers[MODEL_PROJECT_HEADER] = encodeURIComponent(identity.projectName.toWellFormed());
    }
  }

  return Object.keys(headers).length === 0 ? undefined : headers;
}
