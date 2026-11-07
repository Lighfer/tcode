import type { ErrorAttribution } from "@tcode/shared/tcode-protocol-v4";

/**
 * 模型请求失败的可识别类别，只决定界面措辞，不参与重试和故障转移决策
 * （那些由 Agent 的 failure classifier 负责）。
 */
export type ModelFailureKind =
  | "connection_refused"
  | "dns_failed"
  | "timeout"
  | "tls"
  | "proxy"
  | "network"
  | "rate_limited"
  | "server_error"
  | "invalid_response";

interface ModelFailureEvidence {
  /** 错误或重试事件携带的原文（通常是英文的底层说明）。 */
  message?: string | null;
  /** HTTP 状态码；没有响应时为空。 */
  statusCode?: number | null;
  /** Agent 随错误一并下发的结构化归因；旧版本 Agent 可能没有。 */
  attribution?: Pick<
    ErrorAttribution,
    "errorPhase" | "exceptionKind" | "reason" | "source" | "statusCode"
  >;
}

/**
 * 按“越具体越先匹配”的顺序判断连接类失败。
 * “Cannot connect to API: Connect Timeout Error …” 同时含 connect 与 timeout，必须判为超时，
 * 所以通用的 network 放在最后。
 */
const MESSAGE_PATTERNS: ReadonlyArray<readonly [ModelFailureKind, RegExp]> = [
  ["connection_refused", /ECONNREFUSED|connection refused|actively refused/iu],
  ["dns_failed", /ENOTFOUND|EAI_AGAIN|getaddrinfo|could not resolve|name resolution/iu],
  ["tls", /certificate|UNABLE_TO_VERIFY|CERT_[A-Z_]+|self[- ]signed|\b(?:TLS|SSL)\b/iu],
  ["proxy", /\bproxy\b/iu],
  ["timeout", /ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|Connect Timeout|timed? ?out/iu],
  ["network", /Cannot connect to API|ECONNRESET|EPIPE|socket hang up|fetch failed|network/iu],
];

const REASON_TO_KIND: Readonly<Record<string, ModelFailureKind>> = {
  network_error: "network",
  stale_connection: "network",
  proxy_error: "proxy",
  tls_error: "tls",
  timeout: "timeout",
  stream_idle_timeout: "timeout",
  server_error: "server_error",
};

/**
 * Agent 分类器给出的通用英文说明。它们本身没有信息量，界面可以安全地换成按类别写的中文说明，
 * 原文仍保留在“展开详情”和复制内容里。其余错误（含供应商自己的报错原文）一律不替换。
 */
const GENERIC_ADAPTER_MESSAGE_PATTERN =
  /^(?:Cannot connect to API\b.*|Model request failed\.?|Provider marked the model request as retryable\.?|Network connection failed for the provider request\.?|Proxy connection failed for the provider request\.?|TLS validation failed for the provider request\.?|Provider returned a server error\.?)$/isu;

const GENERIC_MODEL_REQUEST_FAILED_PATTERN = /^Model request failed\.?$/iu;

/** 判断一次模型请求失败属于哪一类；证据不足时返回 null，调用方保持原文。 */
export function classifyModelFailure(evidence: ModelFailureEvidence): ModelFailureKind | null {
  const statusCode = evidence.statusCode ?? evidence.attribution?.statusCode ?? null;
  if (statusCode === 429) return "rate_limited";
  if (statusCode !== null && statusCode >= 500 && statusCode <= 599) return "server_error";

  const message = evidence.message?.trim() ?? "";
  for (const [kind, pattern] of MESSAGE_PATTERNS) {
    if (pattern.test(message)) return kind;
  }

  const reason = evidence.attribution?.reason;
  if (reason && reason in REASON_TO_KIND) return REASON_TO_KIND[reason] ?? null;

  // 通用失败说明加“校验类异常”：模型返回的内容不是合法 JSON 或不符合接口格式。
  if (
    GENERIC_MODEL_REQUEST_FAILED_PATTERN.test(message) &&
    evidence.attribution?.exceptionKind === "validation"
  ) {
    return "invalid_response";
  }
  return null;
}

/** 该错误原文是否属于可以被替换成中文说明的通用英文说明。 */
export function isLocalizableModelFailureMessage(message: string): boolean {
  return GENERIC_ADAPTER_MESSAGE_PATTERN.test(message.trim());
}

/**
 * 摘要被换成中文原因后，详情区仍保留原始英文说明，排查问题的人才能看到底层错误原文。
 */
export function composeModelFailureDetail(originalMessage: string, detail?: string): string {
  return [originalMessage.trim(), detail?.trim()].filter(Boolean).join("\n\n");
}

/** 横幅里整句说明的消息键。 */
export function getModelFailureMessageId(kind: ModelFailureKind): string {
  return `chat.error.modelFailure.${kind}`;
}

/** 重试状态里的简短原因消息键。 */
export function getModelFailureRetryReasonMessageId(kind: ModelFailureKind): string {
  return `chat.apiRetryReason.${kind}`;
}
