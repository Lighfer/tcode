import {
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  SseError,
  UnsupportedProtocolVersionError,
} from "@modelcontextprotocol/client";
import type { McpServerFailureKind } from "@tcode/shared";

/**
 * MCP 连接失败的诊断：失败分类与写入状态、日志的错误文本。
 *
 * 分类只依据结构化信息（HTTP 状态码、SDK 错误码、cause 链），不匹配错误文本，规则见 http-diagnostics.spec.md。
 */

type McpTransportKind = "stdio" | "http" | "sse";

/** 沿 cause 追查底层错误的最大深度，防止异常的循环引用。 */
const MAX_CAUSE_DEPTH = 6;

/** 附加到错误文本的底层原因条数与单条长度上限，避免把超长文本带进状态与日志。 */
const MAX_DETAIL_COUNT = 3;
const MAX_DETAIL_CHARS = 300;

/**
 * 读取错误的底层原因。
 *
 * SDK 的 `SdkError` 把底层错误放在 `data.cause`（例如版本协商探测遇到的网络错误），
 * 标准 `Error` 放在 `cause`，两处都要读。
 */
function readCause(error: unknown): unknown {
  if (typeof error !== "object" || error === null) return undefined;
  const standardCause = (error as { cause?: unknown }).cause;
  if (standardCause !== undefined) return standardCause;
  if (SdkError.isInstance(error)) {
    const data = error.data;
    if (typeof data === "object" && data !== null) return (data as { cause?: unknown }).cause;
  }
  return undefined;
}

/** 从错误本身开始沿底层原因依次返回，遇到循环引用或超过深度上限就停止。 */
function collectErrorChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== undefined && !seen.has(current) && chain.length <= MAX_CAUSE_DEPTH) {
    seen.add(current);
    chain.push(current);
    current = readCause(current);
  }
  return chain;
}

/** 错误链里第一个带 HTTP 状态码的节点：HTTP 传输是 `SdkHttpError.status`，SSE 传输是 `SseError.code`。 */
function readHttpStatus(chain: unknown[]): number | undefined {
  for (const node of chain) {
    if (SdkHttpError.isInstance(node)) return node.status;
    if (SseError.isInstance(node) && typeof node.code === "number") return node.code;
  }
  return undefined;
}

function failureKindForHttpStatus(status: number): McpServerFailureKind | undefined {
  if (status === 401) return "authentication_required";
  if (status === 403) return "access_denied";
  if (status === 404) return "server_not_found";
  if (status === 408) return "connection_timeout";
  if (status === 429) return "rate_limited";
  if (status === 502 || status === 503 || status === 504) return "server_unavailable";
  if (status >= 500) return "server_internal_error";
  if (status >= 400) return "protocol_error";
  return undefined;
}

/**
 * SDK 版本协商（auto/pin 的 server/discover 探测）失败的稳定识别。
 *
 * - `SdkError(EraNegotiationFailed)`：探测硬失败；
 * - `UnsupportedProtocolVersionError`：服务器明确不接受固定的协议版本。
 * 注意探测阶段的网络错误和 5xx 也用同一个错误码，调用方必须先排除这两类再判定为版本协商失败。
 */
function isProtocolNegotiationFailure(chain: unknown[]): boolean {
  return chain.some(
    (node) =>
      (SdkError.isInstance(node) && node.code === SdkErrorCode.EraNegotiationFailed) ||
      UnsupportedProtocolVersionError.isInstance(node),
  );
}

/**
 * 链上是否有系统级网络错误：Node、undici、TLS 抛出的带字符串错误码的非 SDK 错误，
 * 如 ECONNREFUSED、ENOTFOUND、UND_ERR_SOCKET、CERT_HAS_EXPIRED。
 * 响应体校验失败（ZodError、SyntaxError）没有字符串错误码，SDK 自己的错误码也不算。
 */
function hasSystemErrorCode(chain: unknown[]): boolean {
  return chain.some(
    (node) =>
      node instanceof Error &&
      !SdkError.isInstance(node) &&
      typeof (node as { code?: unknown }).code === "string",
  );
}

/**
 * 探测阶段的网络错误：协商失败错误码，底层是系统级网络错误。
 *
 * 非标准服务器对探测回出无法解析的响应时同样是协商失败错误码，但底层不是网络错误，
 * 那种情况仍是版本协商问题，不能归为网络不可达。
 */
function isProbeNetworkFailure(chain: unknown[]): boolean {
  const negotiationFailed = chain.some(
    (node) => SdkError.isInstance(node) && node.code === SdkErrorCode.EraNegotiationFailed,
  );
  return negotiationFailed && hasSystemErrorCode(chain);
}

function isRequestTimeout(chain: unknown[]): boolean {
  return chain.some(
    (node) => SdkError.isInstance(node) && node.code === SdkErrorCode.RequestTimeout,
  );
}

/**
 * 判定连接失败的分类。
 *
 * 没有结构化依据时返回 `undefined`，由调用方沿用连接阶段的默认分类。
 * HTTP、SSE 的状态码与网络规则不用于 stdio，stdio 只保留协议协商判断。
 */
export function classifyMcpConnectionFailure(
  error: unknown,
  transport: McpTransportKind,
): McpServerFailureKind | undefined {
  const chain = collectErrorChain(error);

  if (transport !== "stdio") {
    const status = readHttpStatus(chain);
    const statusKind = status === undefined ? undefined : failureKindForHttpStatus(status);
    if (statusKind) return statusKind;
    if (isRequestTimeout(chain)) return "connection_timeout";
    if (isProbeNetworkFailure(chain)) return "network_unreachable";
    // SSE 连接没有建立时没有状态码，错误对象上也没有可用的 cause。
    if (chain.some((node) => SseError.isInstance(node))) return "network_unreachable";
  }

  return isProtocolNegotiationFailure(chain) ? "protocol_negotiation_failed" : undefined;
}

/** 单个底层错误的一行描述；带系统错误码而消息里没有时补上错误码。 */
function describeCause(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  const code = (cause as { code?: unknown } | null)?.code;
  const text =
    typeof code === "string" && !message.includes(code) ? `${code}: ${message}` : message;
  return text.length > MAX_DETAIL_CHARS ? `${text.slice(0, MAX_DETAIL_CHARS)}…` : text;
}

/**
 * 写入状态与日志的错误文本。
 *
 * HTTP、SSE 在 SDK 原文之后追加底层原因链（系统错误码、地址、端口），不含 URL、请求头和响应体；
 * 原文已经包含的内容不重复追加。stdio 的文本保持不变。
 */
export function describeMcpConnectionFailure(error: unknown, transport: McpTransportKind): string {
  const message = error instanceof Error ? error.message : String(error);
  if (transport === "stdio") return message;

  const details: string[] = [];
  for (const cause of collectErrorChain(error).slice(1)) {
    const text = describeCause(cause);
    if (message.includes(text) || details.includes(text)) continue;
    details.push(text);
    if (details.length >= MAX_DETAIL_COUNT) break;
  }

  return details.length > 0 ? `${message}（底层原因：${details.join("；")}）` : message;
}
