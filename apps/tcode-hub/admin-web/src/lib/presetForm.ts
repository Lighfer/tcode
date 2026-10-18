/** 模型配置表单：草稿的还原与编辑、提交内容的构造。模型参数只提交与客户端默认值不同的字段。 */
import { hubModelSettingsSchema, type HubModelSettings } from "@tcode/shared/hub-model-settings";
import type {
  ProviderPresetApiType,
  ProviderPresetEntry,
  ProviderPresetPayload,
} from "../api/types.js";
import { checkOptionMap } from "./modelRules/expression.js";
import {
  applyOverrides,
  diffOverrides,
  modifiedItems,
  restoreItem,
  type ModelParameters,
} from "./modelRules/parameters.js";

/** 管理台展示协议用途，提交仍使用既有严格枚举。 */
export const PRESET_API_TYPE_LABELS: Readonly<Record<ProviderPresetApiType, string>> = {
  "openai-chat-completions": "标准对话接口（OpenAI 兼容）",
  "openai-responses": "Responses 接口（OpenAI）",
  "anthropic-messages": "Claude 兼容接口（Anthropic）",
};

export const PRESET_API_TYPES = Object.keys(PRESET_API_TYPE_LABELS) as ProviderPresetApiType[];

export const MAX_NAME_LENGTH = 64;
export const MAX_MODEL_COUNT = 50;
const MAX_MODEL_ID_LENGTH = 200;
const MAX_API_KEY_LENGTH = 512;

export interface PresetFormValues {
  name: string;
  apiType: ProviderPresetApiType;
  baseUrl: string;
  modelIds: string[];
  defaultModelId: string;
  /** 新 Key；留空表示不设置（新建）或保持原值（编辑）。 */
  apiKey: string;
  clearApiKey: boolean;
  /** 按模型保存的覆盖值；用 Map 避免模型 ID 与对象原型属性同名时出错。 */
  modelSettings: ReadonlyMap<string, HubModelSettings>;
}

export type PresetFormIssue = "name" | "baseUrl" | "models" | "apiKey" | "parameters";

type BuildPresetPayloadResult =
  | { ok: true; payload: ProviderPresetPayload }
  | { ok: false; issue: PresetFormIssue; message?: string };

export function emptyPresetForm(): PresetFormValues {
  return {
    name: "",
    apiType: "openai-chat-completions",
    baseUrl: "",
    modelIds: [],
    defaultModelId: "",
    apiKey: "",
    clearApiKey: false,
    modelSettings: new Map(),
  };
}

/** Hub 不回显 Key，编辑时 Key 输入框始终从空开始。 */
export function formFromPreset(preset: ProviderPresetEntry): PresetFormValues {
  return {
    name: preset.name,
    apiType: preset.apiType,
    baseUrl: preset.baseUrl,
    modelIds: [...preset.modelIds],
    defaultModelId: preset.defaultModelId,
    apiKey: "",
    clearApiKey: false,
    modelSettings: new Map(Object.entries(preset.modelSettings ?? {})),
  };
}

/** 新建时复用已有配置的连接与模型清单；名称、访问密钥与模型参数留给使用者另行设置。 */
export function formFromConnection(preset: ProviderPresetEntry): PresetFormValues {
  return {
    ...emptyPresetForm(),
    apiType: preset.apiType,
    baseUrl: preset.baseUrl,
    modelIds: [...preset.modelIds],
    defaultModelId: preset.defaultModelId,
  };
}

function hasControlCharacter(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** 把输入框里的文本拆成模型 ID：换行、逗号、空白都作分隔，去重并保持顺序。 */
export function splitModelIds(text: string): string[] {
  return [...new Set(text.split(/[\s,，;；]+/u).filter((item) => item !== ""))];
}

/** 服务端对模型 ID 的限制：1–200 个字符且不含控制字符。 */
export function isValidModelId(modelId: string): boolean {
  return (
    modelId.length > 0 && modelId.length <= MAX_MODEL_ID_LENGTH && !hasControlCharacter(modelId)
  );
}

/** 追加模型：已存在的跳过，总数不超过上限；列表原先为空时第一个新模型成为默认模型。 */
export function addModels(values: PresetFormValues, modelIds: readonly string[]): PresetFormValues {
  const next = [...values.modelIds];
  for (const modelId of modelIds) {
    if (next.length >= MAX_MODEL_COUNT) break;
    if (!next.includes(modelId)) next.push(modelId);
  }
  return { ...values, modelIds: next, defaultModelId: values.defaultModelId || (next[0] ?? "") };
}

/** 移除模型及其参数；移除的是默认模型时改用第一个剩余模型。 */
export function removeModel(values: PresetFormValues, modelId: string): PresetFormValues {
  const modelIds = values.modelIds.filter((id) => id !== modelId);
  const modelSettings = new Map(values.modelSettings);
  modelSettings.delete(modelId);
  return {
    ...values,
    modelIds,
    modelSettings,
    defaultModelId: values.defaultModelId === modelId ? (modelIds[0] ?? "") : values.defaultModelId,
  };
}

/** 保存某个模型的覆盖值；没有任何覆盖字段时直接移除记录。 */
export function setModelSettings(
  values: PresetFormValues,
  modelId: string,
  settings: HubModelSettings,
): PresetFormValues {
  const modelSettings = new Map(values.modelSettings);
  if (Object.keys(settings).length === 0) modelSettings.delete(modelId);
  else modelSettings.set(modelId, settings);
  return { ...values, modelSettings };
}

/**
 * 接口类型决定默认的思考与输出长度写法；换类型后这两项的覆盖值不再适用，一并恢复为默认。
 * `reset` 表示确实清除了已有的覆盖值，供界面提示。
 */
export function changeApiType(
  values: PresetFormValues,
  apiType: ProviderPresetApiType,
): { values: PresetFormValues; reset: boolean } {
  if (apiType === values.apiType) return { values, reset: false };
  let reset = false;
  const modelSettings = new Map<string, HubModelSettings>();
  for (const [modelId, settings] of values.modelSettings) {
    const items = modifiedItems(settings);
    reset ||= items.includes("thinking") || items.includes("outputMap");
    const kept = restoreItem(restoreItem(settings, "thinking"), "outputMap");
    if (Object.keys(kept).length > 0) modelSettings.set(modelId, kept);
  }
  return { values: { ...values, apiType, modelSettings }, reset };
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

/** 按默认值重新计算某个模型要提交的差异；表达式或数值不合法时返回原因。 */
function settingsToSubmit(
  modelId: string,
  overrides: HubModelSettings,
  builtin: ModelParameters,
): { ok: true; settings: HubModelSettings } | { ok: false; message: string } {
  const diff = diffOverrides(builtin, applyOverrides(builtin, overrides));
  const mapProblem =
    (diff.reasoningLevel?.map !== undefined
      ? checkOptionMap(diff.reasoningLevel.map, "reasoningLevel")
      : null) ??
    (diff.maxOutputTokens?.map !== undefined
      ? checkOptionMap(diff.maxOutputTokens.map, "maxOutputTokens")
      : null);
  if (mapProblem) return { ok: false, message: `模型 ${modelId} 的请求写法有误：${mapProblem}` };
  const parsed = hubModelSettingsSchema.safeParse(diff);
  if (!parsed.success) {
    return { ok: false, message: `模型 ${modelId} 的参数不合法，请检查数值与思考档位。` };
  }
  return { ok: true, settings: parsed.data };
}

/**
 * 只做常见问题的本地预检，Hub 才是校验的唯一权威。
 * `builtinOf` 返回模型的客户端默认参数，已改回默认值的字段不会被提交。
 */
export function buildPresetPayload(
  values: PresetFormValues,
  builtinOf: (modelId: string) => ModelParameters,
): BuildPresetPayloadResult {
  const rawName = values.name.trim();
  if (rawName.length > MAX_NAME_LENGTH) return { ok: false, issue: "name" };

  const baseUrl = values.baseUrl.trim();
  if (!isValidBaseUrl(baseUrl)) return { ok: false, issue: "baseUrl" };

  const { modelIds } = values;
  if (modelIds.length === 0 || modelIds.length > MAX_MODEL_COUNT) {
    return { ok: false, issue: "models" };
  }

  if (
    !values.clearApiKey &&
    (/\s/u.test(values.apiKey) || values.apiKey.length > MAX_API_KEY_LENGTH)
  ) {
    return { ok: false, issue: "apiKey" };
  }

  const entries: Array<[string, HubModelSettings]> = [];
  for (const modelId of modelIds) {
    const overrides = values.modelSettings.get(modelId);
    if (!overrides) continue;
    const result = settingsToSubmit(modelId, overrides, builtinOf(modelId));
    if (!result.ok) return { ok: false, issue: "parameters", message: result.message };
    if (Object.keys(result.settings).length > 0) entries.push([modelId, result.settings]);
  }

  const payload: ProviderPresetPayload = {
    name: rawName || `${modelIds[0]!.slice(0, 50)} 模型服务`,
    apiType: values.apiType,
    baseUrl,
    modelIds: [...modelIds],
    defaultModelId: modelIds.includes(values.defaultModelId) ? values.defaultModelId : modelIds[0]!,
    // 已移除模型不发布设置；空对象明确撤销旧覆盖，而非省略后被服务端保留。
    modelSettings: Object.fromEntries(entries),
  };
  if (values.clearApiKey) payload.apiKey = null;
  else if (values.apiKey !== "") payload.apiKey = values.apiKey;
  return { ok: true, payload };
}
