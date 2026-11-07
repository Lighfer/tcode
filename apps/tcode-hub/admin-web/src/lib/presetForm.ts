/** 模型配置表单：草稿的还原与编辑、提交内容的构造。模型参数只提交与客户端默认值不同的字段。 */
import { hubModelSettingsSchema, type HubModelSettings } from "@tcode/shared/hub-model-settings";
import type {
  ProviderPresetApiType,
  ProviderPresetEntry,
  ProviderPresetPayload,
} from "../api/types.js";
import type { BuiltinRules, ModelIdentity } from "./modelRules/builtinRules.js";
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

/** 模型的思考覆盖值（档位与请求写法）。 */
type ThinkingOverride = NonNullable<HubModelSettings["reasoningLevel"]>;

/**
 * 给新加入草稿的模型决定默认思考；返回 `undefined` 表示沿用客户端的默认值。
 * 是否套用由界面按客户端内置规则是否识别该模型决定，表单层只负责把结果写进草稿。
 */
export type DefaultThinkingOf = (identity: ModelIdentity) => ThinkingOverride | undefined;

/** 「不支持」思考：只有一个 disabled 档位且映射为空，请求里不带任何思考字段；每次返回新对象，草稿之间互不共享。 */
const unsupportedThinking = (): ThinkingOverride => ({ values: ["disabled"], map: "{}" });

/**
 * 未识别模型的默认思考。客户端对未识别模型使用同时携带多种字段的通用写法，默认档位的取值
 * 与部分网关的约定不符时，首条消息就会被上游拒绝；服务是否支持思考、用哪种写法只有管理员知道，
 * 所以在管理员明确选择之前先按「不支持」保存。已识别的模型沿用客户端的默认值。
 * 识别结果取决于模型 ID、接口类型与服务地址，按调用那一刻草稿里的值判断。
 */
export function defaultThinkingByRules(rules: Pick<BuiltinRules, "recognizes">): DefaultThinkingOf {
  return (identity) => (rules.recognizes(identity) ? undefined : unsupportedThinking());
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

/**
 * 新建时复用已有配置的连接与模型清单；名称、访问密钥与模型参数留给使用者另行设置。
 * 复制来的模型同样是新加入新配置的模型，未识别的按 `defaultThinkingOf` 套用默认思考。
 */
export function formFromConnection(
  preset: ProviderPresetEntry,
  defaultThinkingOf?: DefaultThinkingOf,
): PresetFormValues {
  const defaults: Array<[string, HubModelSettings]> = [];
  for (const modelId of preset.modelIds) {
    const reasoningLevel = defaultThinkingOf?.({
      modelId,
      apiType: preset.apiType,
      baseUrl: preset.baseUrl,
    });
    if (reasoningLevel) defaults.push([modelId, { reasoningLevel }]);
  }
  return {
    ...emptyPresetForm(),
    apiType: preset.apiType,
    baseUrl: preset.baseUrl,
    modelIds: [...preset.modelIds],
    defaultModelId: preset.defaultModelId,
    modelSettings: new Map(defaults),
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

/**
 * 追加模型：已存在的跳过，总数不超过上限；列表原先为空时第一个新模型成为默认模型。
 * `defaultThinkingOf` 给出新加入模型的默认思考，已在列表里的模型保持原有设置。
 */
export function addModels(
  values: PresetFormValues,
  modelIds: readonly string[],
  defaultThinkingOf?: DefaultThinkingOf,
): PresetFormValues {
  const next = [...values.modelIds];
  const defaults: Array<[string, HubModelSettings]> = [];
  for (const modelId of modelIds) {
    if (next.length >= MAX_MODEL_COUNT) break;
    if (next.includes(modelId)) continue;
    next.push(modelId);

    const reasoningLevel = defaultThinkingOf?.({
      modelId,
      apiType: values.apiType,
      baseUrl: values.baseUrl,
    });
    if (reasoningLevel) defaults.push([modelId, { reasoningLevel }]);
  }
  return {
    ...values,
    modelIds: next,
    // 没有默认思考要写入时沿用原 Map，避免无谓地产生新对象。
    modelSettings:
      defaults.length > 0 ? new Map([...values.modelSettings, ...defaults]) : values.modelSettings,
    defaultModelId: values.defaultModelId || (next[0] ?? ""),
  };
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
 * 思考写法被清除的模型，若 `defaultThinkingOf` 给出默认思考（未识别模型回到「不支持」），
 * 就写回该默认，而不是落回客户端的通用写法；原本没有思考覆盖值的模型不受影响。
 */
export function changeApiType(
  values: PresetFormValues,
  apiType: ProviderPresetApiType,
  defaultThinkingOf?: DefaultThinkingOf,
): { values: PresetFormValues; reset: boolean } {
  if (apiType === values.apiType) return { values, reset: false };
  let reset = false;
  const modelSettings = new Map<string, HubModelSettings>();
  for (const [modelId, settings] of values.modelSettings) {
    const items = modifiedItems(settings);
    const clearedThinking = items.includes("thinking");
    reset ||= clearedThinking || items.includes("outputMap");
    const restored = restoreItem(restoreItem(settings, "thinking"), "outputMap");
    const reasoningLevel = clearedThinking
      ? defaultThinkingOf?.({ modelId, apiType, baseUrl: values.baseUrl })
      : undefined;
    const kept = reasoningLevel ? { ...restored, reasoningLevel } : restored;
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
