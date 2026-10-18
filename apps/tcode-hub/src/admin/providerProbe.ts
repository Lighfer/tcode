import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import type { ProviderPresetApiType } from "../store/providerPresetInput.js";

const PROBE_TIMEOUT_MS = 15_000;
const PROBE_MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_PROBE_MODELS = 1000;
/** 与模型配置保存时的模型 ID 长度上限一致，超出的 ID 保存不了，探测结果里不给。 */
const MAX_MODEL_ID_LENGTH = 200;
const ANTHROPIC_VERSION = "2023-06-01";

export type ProbeKind =
  | "ok"
  | "auth"
  | "not-found"
  | "redirect"
  | "http-error"
  | "timeout"
  | "network"
  | "tls"
  | "invalid-response";

export interface ProbeModel {
  readonly id: string;
  readonly contextWindow?: number;
  readonly maxOutputTokens?: number;
}

export interface ProbeResult {
  readonly ok: boolean;
  readonly kind: ProbeKind;
  /** 上游返回的 HTTP 状态；没有收到响应时为 null。 */
  readonly status: number | null;
  readonly latencyMs: number;
  readonly url: string;
  readonly message: string;
  readonly models: readonly ProbeModel[];
  /** 上游模型超过 1000 个时只返回前 1000 个。 */
  readonly truncated: boolean;
}

interface ProbeRequest {
  readonly apiType: ProviderPresetApiType;
  readonly baseUrl: string;
  readonly apiKey: string | null;
}

interface ProbeOptions {
  readonly timeoutMs?: number;
  readonly maxBodyBytes?: number;
}

interface RawResponse {
  readonly status: number;
  /** 只有 2xx 才读取正文；其余状态与超限都为 null。 */
  readonly body: Buffer | null;
  readonly tooLarge: boolean;
}

/** 与客户端取模型列表的地址约定一致：以 /models 结尾原样使用，Anthropic 协议补 /v1。 */
export function resolveModelsUrl(apiType: ProviderPresetApiType, baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/u, "");
  if (/\/models$/iu.test(trimmed)) return trimmed;
  if (apiType === "anthropic-messages") {
    return /\/v1$/iu.test(trimmed) ? `${trimmed}/models` : `${trimmed}/v1/models`;
  }
  return `${trimmed}/models`;
}

function buildHeaders(
  apiType: ProviderPresetApiType,
  apiKey: string | null,
): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json", "User-Agent": "TCode-Hub" };
  if (apiKey === null) return headers;
  if (apiType === "anthropic-messages") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = ANTHROPIC_VERSION;
  } else {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

/**
 * 发出一次 GET。使用独立且不保持连接的 Agent，因此不会被进程级代理配置接管；
 * 不跟随重定向；非 2xx 立即断开而不读取正文，正文超限即中止。
 */
function fetchOnce(
  url: URL,
  headers: Record<string, string>,
  timeoutMs: number,
  maxBodyBytes: number,
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const secure = url.protocol === "https:";
    const agent = secure
      ? new HttpsAgent({ keepAlive: false })
      : new HttpAgent({ keepAlive: false });
    const send = secure ? httpsRequest : httpRequest;
    const request = send(
      url,
      { method: "GET", headers, agent, signal: AbortSignal.timeout(timeoutMs) },
      (response) => {
        const status = response.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          response.destroy();
          resolve({ status, body: null, tooLarge: false });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBodyBytes) {
            response.destroy();
            resolve({ status, body: null, tooLarge: true });
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => resolve({ status, body: Buffer.concat(chunks), tooLarge: false }));
        response.on("error", reject);
      },
    );
    request.on("error", reject);
    request.end();
  });
}

const TLS_ERROR_CODE =
  /^(CERT_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_|ERR_TLS_|ERR_SSL_|ERR_OSSL_|EPROTO)/u;

const NETWORK_ERROR_TEXT: Readonly<Record<string, string>> = {
  ECONNREFUSED: "连接被拒绝，端口未监听或被防火墙拦截",
  ENOTFOUND: "域名无法解析",
  EAI_AGAIN: "域名无法解析",
  EHOSTUNREACH: "主机不可达",
  ENETUNREACH: "网络不可达",
  ECONNRESET: "连接被对端重置",
};

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

function classifyFailure(error: unknown, timeoutMs: number): Pick<ProbeResult, "kind" | "message"> {
  const code = errorCode(error);
  if ((error as { name?: unknown } | null)?.name === "AbortError" || code === "ABORT_ERR") {
    return {
      kind: "timeout",
      message: `连接或响应超过 ${timeoutMs / 1000} 秒，请检查地址、端口与网络`,
    };
  }
  if (TLS_ERROR_CODE.test(code)) {
    return {
      kind: "tls",
      message: `HTTPS 握手或证书校验失败（${code}）；自签名证书需要先在 Hub 所在机器上信任，或改用 http 地址`,
    };
  }
  return {
    kind: "network",
    message: `无法连接上游：${NETWORK_ERROR_TEXT[code] ?? (code || "网络错误")}`,
  };
}

function classifyStatus(status: number): Pick<ProbeResult, "kind" | "message"> {
  if (status >= 300 && status < 400) {
    return {
      kind: "redirect",
      message: `上游返回重定向（HTTP ${status}）；Hub 不会跟随重定向，请直接填写最终地址`,
    };
  }
  if (status === 401 || status === 403) {
    return {
      kind: "auth",
      message: `上游拒绝了凭据（HTTP ${status}），请检查 API Key 是否正确、是否有权限`,
    };
  }
  if (status === 404) {
    return {
      kind: "not-found",
      message: "上游返回 404，常见原因是接口地址缺少或多写了 /v1 等前缀",
    };
  }
  return { kind: "http-error", message: `上游返回 HTTP ${status}` };
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

function field(record: object, key: string): unknown {
  return (record as Record<string, unknown>)[key];
}

function modelId(entry: unknown): string | undefined {
  const raw =
    typeof entry === "string"
      ? entry
      : entry && typeof entry === "object"
        ? field(entry, "id")
        : undefined;
  const id = typeof raw === "string" ? raw.trim() : "";
  return id && id.length <= MAX_MODEL_ID_LENGTH ? id : undefined;
}

function toProbeModel(id: string, entry: unknown): ProbeModel {
  if (!entry || typeof entry !== "object") return { id };
  const top = field(entry, "top_provider");
  const topProvider = top && typeof top === "object" ? top : {};
  const contextWindow = positiveInt(
    field(entry, "context_length") ??
      field(entry, "context_window") ??
      field(entry, "max_model_len") ??
      field(topProvider, "context_length"),
  );
  const maxOutputTokens = positiveInt(
    field(entry, "max_output_tokens") ??
      field(entry, "max_completion_tokens") ??
      field(topProvider, "max_completion_tokens"),
  );
  return {
    id,
    ...(contextWindow ? { contextWindow } : {}),
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
  };
}

/** 与客户端解析模型列表的形状一致：顶层数组、`data` 数组或 `models` 数组。 */
function parseModels(payload: unknown): { models: ProbeModel[]; truncated: boolean } {
  const record = payload && typeof payload === "object" ? payload : undefined;
  const entries: unknown[] = Array.isArray(payload)
    ? payload
    : record && Array.isArray(field(record, "data"))
      ? (field(record, "data") as unknown[])
      : record && Array.isArray(field(record, "models"))
        ? (field(record, "models") as unknown[])
        : [];
  const models: ProbeModel[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const id = modelId(entry);
    if (id === undefined || seen.has(id)) continue;
    if (models.length >= MAX_PROBE_MODELS) return { models, truncated: true };
    seen.add(id);
    models.push(toProbeModel(id, entry));
  }
  return { models, truncated: false };
}

function readModels(
  raw: RawResponse,
  maxBodyBytes: number,
): { models: ProbeModel[]; truncated: boolean } | Pick<ProbeResult, "message"> {
  if (raw.tooLarge || raw.body === null) {
    return { message: `上游响应过大（超过 ${maxBodyBytes / 1024 / 1024} MiB），已中止读取` };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw.body.toString("utf8"));
  } catch {
    return { message: "上游返回的内容不是 JSON，请确认地址指向模型服务的 API 前缀" };
  }
  const parsed = parseModels(payload);
  return parsed.models.length > 0 ? parsed : { message: "上游返回的模型列表为空或格式无法识别" };
}

/**
 * 向上游发一次模型列表 GET，判断连通性并取回模型 ID 与上下文长度。
 * 不发模型推理请求，不回传响应正文；结果只代表 Hub 所在网络到上游的可达性。
 */
export async function probeProvider(
  input: ProbeRequest,
  options: ProbeOptions = {},
): Promise<ProbeResult> {
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  const maxBodyBytes = options.maxBodyBytes ?? PROBE_MAX_BODY_BYTES;
  const url = resolveModelsUrl(input.apiType, input.baseUrl);
  const started = performance.now();
  const finish = (
    outcome: Pick<ProbeResult, "kind" | "message"> & Partial<ProbeResult>,
  ): ProbeResult => ({
    ok: outcome.kind === "ok",
    status: null,
    models: [],
    truncated: false,
    ...outcome,
    latencyMs: Math.round(performance.now() - started),
    url,
  });

  let raw: RawResponse;
  try {
    raw = await fetchOnce(
      new URL(url),
      buildHeaders(input.apiType, input.apiKey),
      timeoutMs,
      maxBodyBytes,
    );
  } catch (error) {
    return finish(classifyFailure(error, timeoutMs));
  }
  if (raw.status < 200 || raw.status >= 300) {
    return finish({ ...classifyStatus(raw.status), status: raw.status });
  }
  const result = readModels(raw, maxBodyBytes);
  if ("message" in result)
    return finish({ kind: "invalid-response", status: raw.status, message: result.message });
  return finish({
    kind: "ok",
    status: raw.status,
    message: `已连通，获取到 ${result.models.length}${result.truncated ? "+" : ""} 个模型`,
    ...result,
  });
}
