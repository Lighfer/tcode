import { resolveRuntimeTCodeEndpointOrigin } from "@tcode/shared";
import { createServiceLogger } from "../logger/serviceLogger.js";

const PRESETS_PATH = "/api/v1/client/provider-presets";
const PRESETS_TIMEOUT_MS = 3_000;
const MAX_NAME_LENGTH = 64;

const API_TYPES = ["openai-chat-completions", "openai-responses", "anthropic-messages"] as const;

export type HubProviderApiType = (typeof API_TYPES)[number];

/** 管理员在 Hub 登记的一份推荐模型配置，字段规则见 `apps/tcode-hub/hub.spec.md` 的「推荐模型配置」。 */
export interface HubProviderPreset {
  readonly name: string;
  readonly apiType: HubProviderApiType;
  readonly baseUrl: string;
  readonly modelIds: readonly string[];
  readonly defaultModelId: string;
  /** Hub 明文下发；未设置时为 `null`。 */
  readonly apiKey: string | null;
}

export type HubProviderPresetsUnavailableReason =
  | "timeout"
  | "network"
  | "http-error"
  | "invalid-response";

export type HubProviderPresetsResult =
  | { readonly status: "ready"; readonly presets: readonly HubProviderPreset[] }
  | { readonly status: "empty" }
  | {
      readonly status: "unavailable";
      readonly reason: HubProviderPresetsUnavailableReason;
      readonly detail: string;
    };

interface FetchHubProviderPresetsOptions {
  readonly endpointOrigin?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

const unavailable = (
  reason: HubProviderPresetsUnavailableReason,
  detail: string,
): HubProviderPresetsResult => ({ status: "unavailable", reason, detail });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isApiType(value: unknown): value is HubProviderApiType {
  return (API_TYPES as readonly unknown[]).includes(value);
}

function isValidBaseUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

function isModelIdList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((id) => typeof id === "string" && id !== "" && id === id.trim()) &&
    new Set(value).size === value.length
  );
}

function isValidApiKey(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && /^\S+$/u.test(value));
}

/** 校验失败时返回只描述位置的固定说明：响应里的取值（尤其是 Key）不能进入错误信息与日志。 */
function parsePreset(value: unknown): HubProviderPreset | string {
  if (!isRecord(value)) return "不是对象";
  const { name, apiType, baseUrl, modelIds, defaultModelId, apiKey } = value;
  if (typeof name !== "string" || !name.trim() || name.trim().length > MAX_NAME_LENGTH) {
    return "name 不合法";
  }
  if (!isApiType(apiType)) return "apiType 不合法";
  if (!isValidBaseUrl(baseUrl)) return "baseUrl 不合法";
  if (!isModelIdList(modelIds)) return "modelIds 不合法";
  if (typeof defaultModelId !== "string" || !modelIds.includes(defaultModelId)) {
    return "defaultModelId 不合法";
  }
  if (!isValidApiKey(apiKey)) return "apiKey 不合法";
  return { name: name.trim(), apiType, baseUrl, modelIds, defaultModelId, apiKey };
}

function parsePresets(payload: unknown): HubProviderPresetsResult {
  if (!isRecord(payload) || payload.success !== true || !isRecord(payload.data)) {
    return unavailable("invalid-response", "响应不是成功的信封");
  }
  const { presets } = payload.data;
  if (!Array.isArray(presets)) return unavailable("invalid-response", "缺少 presets 数组");
  const parsed: HubProviderPreset[] = [];
  for (const [index, item] of presets.entries()) {
    const preset = parsePreset(item);
    if (typeof preset === "string") {
      return unavailable("invalid-response", `第 ${index + 1} 项${preset}`);
    }
    parsed.push(preset);
  }
  return parsed.length === 0 ? { status: "empty" } : { status: "ready", presets: parsed };
}

function describeNetworkError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = (error.cause as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? code : error.message;
}

/**
 * 读取 Hub 上的推荐模型配置。请求只发往内网 Hub 端点，不带请求体与凭据，
 * 也不跟随重定向：响应会被用来创建带 Key 的供应商，不能由其他主机代答。
 * 超时同时覆盖响应头与响应体，任何失败都以结果值返回而不抛出，由调用方回到手动配置。
 */
export async function fetchHubProviderPresets(
  options: FetchHubProviderPresetsOptions = {},
): Promise<HubProviderPresetsResult> {
  const {
    endpointOrigin = resolveRuntimeTCodeEndpointOrigin(),
    fetchImpl = globalThis.fetch,
    timeoutMs = PRESETS_TIMEOUT_MS,
  } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${endpointOrigin}${PRESETS_PATH}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status === 404) return { status: "empty" };
    if (!response.ok) return unavailable("http-error", `HTTP ${response.status}`);
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      if (controller.signal.aborted) throw error;
      return unavailable("invalid-response", "响应不是合法的 JSON");
    }
    return parsePresets(payload);
  } catch (error) {
    return controller.signal.aborted
      ? unavailable("timeout", `${timeoutMs} 毫秒内没有得到响应`)
      : unavailable("network", describeNetworkError(error));
  } finally {
    clearTimeout(timer);
  }
}

/** 读取推荐配置并记录结果摘要；日志只含数量与失败原因，响应里的 Key 不进入日志。 */
export async function loadHubProviderPresets(): Promise<HubProviderPresetsResult> {
  const result = await fetchHubProviderPresets();
  const log = createServiceLogger("hub-provider-presets");
  if (result.status === "unavailable") {
    log.warn(undefined, `读取 Hub 推荐模型配置失败: ${result.reason}（${result.detail}）`);
  } else {
    log.info(
      undefined,
      `读取 Hub 推荐模型配置: ${result.status === "ready" ? result.presets.length : 0} 项`,
    );
  }
  return result;
}
