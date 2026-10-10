import type {
  ProviderPresetApiType,
  ProviderPresetEntry,
  ProviderPresetPayload,
} from "../api/types.js";
import { hubModelSettingsSchema, type HubModelSettings } from "@tcode/shared/hub-model-settings";

/** 管理台展示协议用途，提交仍使用既有严格枚举。 */
export const PRESET_API_TYPE_LABELS: Readonly<Record<ProviderPresetApiType, string>> = {
  "openai-chat-completions": "标准对话接口（OpenAI 兼容）",
  "openai-responses": "Responses 接口（OpenAI）",
  "anthropic-messages": "Claude 兼容接口（Anthropic）",
};

export const PRESET_API_TYPES = Object.keys(PRESET_API_TYPE_LABELS) as ProviderPresetApiType[];

const MAX_NAME_LENGTH = 64;
const MAX_MODEL_COUNT = 50;
const MAX_API_KEY_LENGTH = 512;

export interface PresetModelSettingDraft extends Omit<
  HubModelSettings,
  "maxImages" | "contextWindow" | "reasoningLevel" | "maxOutputTokens"
> {
  maxImagesValue: string;
  contextWindowValue?: string;
  maxOutputTokensValue?: string;
  reasoningLevelValues?: readonly string[];
  reasoningLevelMapValue?: string;
  maxOutputTokensMapValue?: string;
}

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
  modelSettings?: Record<string, PresetModelSettingDraft>;
}

export type PresetFormIssue = "name" | "baseUrl" | "models" | "apiKey" | "images" | "parameters";

type BuildPresetPayloadResult =
  | { ok: true; payload: ProviderPresetPayload }
  | { ok: false; issue: PresetFormIssue; message?: string };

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
    ...(preset.modelSettings
      ? {
          modelSettings: Object.fromEntries(
            Object.entries(preset.modelSettings).map(([id, settings]) => [
              id,
              {
                ...Object.fromEntries(
                  Object.entries(settings).filter(
                    ([key]) =>
                      !["maxImages", "contextWindow", "maxOutputTokens", "reasoningLevel"].includes(
                        key,
                      ),
                  ),
                ),
                maxImagesValue:
                  settings.maxImages === null
                    ? "unlimited"
                    : settings.maxImages === undefined
                      ? ""
                      : String(settings.maxImages),
                ...(settings.contextWindow !== undefined
                  ? { contextWindowValue: String(settings.contextWindow) }
                  : {}),
                ...(settings.maxOutputTokens?.max !== undefined
                  ? { maxOutputTokensValue: String(settings.maxOutputTokens.max) }
                  : {}),
                ...(settings.maxOutputTokens?.map !== undefined
                  ? { maxOutputTokensMapValue: settings.maxOutputTokens.map }
                  : {}),
                ...(settings.reasoningLevel?.values !== undefined
                  ? { reasoningLevelValues: settings.reasoningLevel.values }
                  : {}),
                ...(settings.reasoningLevel?.map !== undefined
                  ? { reasoningLevelMapValue: settings.reasoningLevel.map }
                  : {}),
              },
            ]),
          ),
        }
      : {}),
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
  if (values.modelSettings !== undefined) {
    const entries: Array<[string, NonNullable<ProviderPresetPayload["modelSettings"]>[string]]> =
      [];
    for (const modelId of modelIds) {
      if (!Object.hasOwn(values.modelSettings, modelId)) continue;
      const settings = values.modelSettings[modelId]!;
      const {
        maxImagesValue: _images,
        contextWindowValue,
        maxOutputTokensValue,
        reasoningLevelValues,
        reasoningLevelMapValue,
        maxOutputTokensMapValue,
        ...capabilities
      } = settings;
      const text = settings.maxImagesValue.trim();
      const count = text === "unlimited" ? null : text ? Number(text) : undefined;
      if (
        settings.supportsImage &&
        text &&
        text !== "unlimited" &&
        (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 1000)
      )
        return { ok: false, issue: "images" };
      const reasoningMap = reasoningLevelMapValue?.trim();
      const outputMap = maxOutputTokensMapValue?.trim();
      const reasoningLevel = {
        ...(reasoningLevelValues !== undefined ? { values: reasoningLevelValues } : {}),
        ...(reasoningMap ? { map: reasoningMap } : {}),
      };
      const maxOutputTokens = {
        ...(maxOutputTokensValue?.trim() ? { max: Number(maxOutputTokensValue) } : {}),
        ...(outputMap ? { map: outputMap } : {}),
      };
      const parsed = hubModelSettingsSchema.safeParse({
        ...capabilities,
        ...(settings.supportsImage !== false && count !== undefined ? { maxImages: count } : {}),
        ...(contextWindowValue?.trim() ? { contextWindow: Number(contextWindowValue) } : {}),
        ...(Object.keys(reasoningLevel).length ? { reasoningLevel } : {}),
        ...(Object.keys(maxOutputTokens).length ? { maxOutputTokens } : {}),
      });
      if (!parsed.success)
        return {
          ok: false,
          issue: "parameters",
          message: `模型 ${modelId} 的参数不合法，请检查正整数、思考档位和映射表达式。`,
        };
      if (Object.keys(parsed.data).length) entries.push([modelId, parsed.data]);
    }
    // 已移除模型不发布设置；空对象明确撤销旧覆盖，而非省略后被服务端保留。
    payload.modelSettings = Object.fromEntries(entries);
  }
  if (values.clearApiKey) payload.apiKey = null;
  else if (values.apiKey !== "") payload.apiKey = values.apiKey;
  return { ok: true, payload };
}
