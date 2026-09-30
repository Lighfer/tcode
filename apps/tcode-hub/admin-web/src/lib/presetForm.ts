import type {
  ProviderPresetApiType,
  ProviderPresetEntry,
  ProviderPresetPayload,
} from "../api/types.js";

/** 协议名是产品与接口标识，中英文界面共用同一写法。 */
export const PRESET_API_TYPE_LABELS: Readonly<Record<ProviderPresetApiType, string>> = {
  "openai-chat-completions": "OpenAI Chat Completions",
  "openai-responses": "OpenAI Responses",
  "anthropic-messages": "Anthropic Messages",
};

export const PRESET_API_TYPES = Object.keys(PRESET_API_TYPE_LABELS) as ProviderPresetApiType[];

const MAX_NAME_LENGTH = 64;
const MAX_MODEL_COUNT = 50;
const MAX_API_KEY_LENGTH = 512;

export interface PresetFormValues {
  name: string;
  apiType: ProviderPresetApiType;
  baseUrl: string;
  /** 每行一个模型 ID，也接受逗号分隔。 */
  modelIdsText: string;
  defaultModelId: string;
  /** 新 Key；留空表示不设置（新建）或保持原值（编辑）。 */
  apiKey: string;
  clearApiKey: boolean;
}

export type PresetFormIssue = "name" | "baseUrl" | "models" | "apiKey";

type BuildPresetPayloadResult =
  | { ok: true; payload: ProviderPresetPayload }
  | { ok: false; issue: PresetFormIssue };

export function emptyPresetForm(): PresetFormValues {
  return {
    name: "",
    apiType: "openai-chat-completions",
    baseUrl: "",
    modelIdsText: "",
    defaultModelId: "",
    apiKey: "",
    clearApiKey: false,
  };
}

/** Hub 不回显 Key，编辑时 Key 输入框始终从空开始。 */
export function formFromPreset(preset: ProviderPresetEntry): PresetFormValues {
  return {
    name: preset.name,
    apiType: preset.apiType,
    baseUrl: preset.baseUrl,
    modelIdsText: preset.modelIds.join("\n"),
    defaultModelId: preset.defaultModelId,
    apiKey: "",
    clearApiKey: false,
  };
}

export function parseModelIdsText(text: string): string[] {
  const modelIds = text
    .split(/[\r\n,]+/)
    .map((item) => item.trim())
    .filter((item) => item !== "");
  return [...new Set(modelIds)];
}

function isValidBaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username &&
      !url.password &&
      !value.includes("#")
    );
  } catch {
    return false;
  }
}

/** 只做常见问题的本地预检，Hub 才是校验的唯一权威（控制字符等罕见情形由其返回原因）。 */
export function buildPresetPayload(values: PresetFormValues): BuildPresetPayloadResult {
  const name = values.name.trim();
  if (!name || name.length > MAX_NAME_LENGTH) return { ok: false, issue: "name" };

  const baseUrl = values.baseUrl.trim();
  if (!isValidBaseUrl(baseUrl)) return { ok: false, issue: "baseUrl" };

  const modelIds = parseModelIdsText(values.modelIdsText);
  if (modelIds.length === 0 || modelIds.length > MAX_MODEL_COUNT) {
    return { ok: false, issue: "models" };
  }

  if (
    !values.clearApiKey &&
    (/\s/.test(values.apiKey) || values.apiKey.length > MAX_API_KEY_LENGTH)
  ) {
    return { ok: false, issue: "apiKey" };
  }

  const payload: ProviderPresetPayload = {
    name,
    apiType: values.apiType,
    baseUrl,
    modelIds,
    defaultModelId: modelIds.includes(values.defaultModelId) ? values.defaultModelId : modelIds[0]!,
  };
  if (values.clearApiKey) payload.apiKey = null;
  else if (values.apiKey !== "") payload.apiKey = values.apiKey;
  return { ok: true, payload };
}
