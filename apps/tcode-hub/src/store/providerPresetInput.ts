import { hubModelSettingsSchema, type HubModelSettings } from "@tcode/shared/hub-model-settings";

/** 与客户端供应商协议枚举保持一致；Hub不引用Provider运行时，在此声明协议值。 */
export const PROVIDER_PRESET_API_TYPES = [
  "openai-chat-completions",
  "openai-responses",
  "anthropic-messages",
] as const;

export type ProviderPresetApiType = (typeof PROVIDER_PRESET_API_TYPES)[number];

export type PresetModelSettings = HubModelSettings;

const MAX_NAME_LENGTH = 64;
const MAX_MODEL_COUNT = 50;
const MAX_MODEL_ID_LENGTH = 200;
const MAX_API_KEY_LENGTH = 512;

/** 校验后的推荐模型配置写入内容。 */
export interface ProviderPresetInput {
  name: string;
  apiType: ProviderPresetApiType;
  baseUrl: string;
  modelIds: string[];
  defaultModelId: string;
  /** `undefined`：更新时保持原值（创建时等同未设置）；`null`：清除。 */
  apiKey: string | null | undefined;
  /** 缺省更新时保持已有设置；空对象明确恢复目录能力。 */
  modelSettings?: Record<string, PresetModelSettings>;
}

/** 请求内容不合法：消息面向管理员，由管理接口原样转成 400。 */
export class ProviderPresetInputError extends Error {}

function parseModelSettings(
  value: unknown,
  modelIds: readonly string[],
): Record<string, PresetModelSettings> | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new ProviderPresetInputError("模型参数设置必须是按模型ID分组的对象");
  const entries: Array<[string, PresetModelSettings]> = [];
  for (const [modelId, settings] of Object.entries(value)) {
    if (!modelIds.includes(modelId))
      throw new ProviderPresetInputError(`参数设置引用未登记的模型：${modelId}`);
    const parsed = hubModelSettingsSchema.safeParse(settings);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path.join(".") || "设置";
      throw new ProviderPresetInputError(
        `模型${modelId}的${field}不合法，请检查参数类型、数值、档位或映射表达式`,
      );
    }
    entries.push([modelId, parsed.data]);
  }
  return Object.fromEntries(
    modelIds.flatMap((modelId) => {
      const settings = entries.find(([id]) => id === modelId)?.[1] as
        | PresetModelSettings
        | undefined;
      return settings ? [[modelId, settings]] : [];
    }),
  );
}

function hasControlCharacter(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function parseName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > MAX_NAME_LENGTH || hasControlCharacter(name)) {
    throw new ProviderPresetInputError(`名称需为 1–${MAX_NAME_LENGTH} 个字符，且不含控制字符`);
  }
  return name;
}

function parseApiType(value: unknown): ProviderPresetApiType {
  const apiType = PROVIDER_PRESET_API_TYPES.find((candidate) => candidate === value);
  if (!apiType) {
    throw new ProviderPresetInputError(`协议必须是 ${PROVIDER_PRESET_API_TYPES.join("、")} 之一`);
  }
  return apiType;
}

/** 只去掉首尾空白与末尾斜杠，不自动补 `/v1`：接口前缀由管理员写全，与客户端自定义供应商一致。 */
function parseBaseUrl(value: unknown): string {
  const baseUrl = typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ProviderPresetInputError("接口地址不是合法的 URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ProviderPresetInputError("接口地址必须以 http:// 或 https:// 开头");
  }
  if (url.username || url.password) {
    throw new ProviderPresetInputError("接口地址不能包含用户名或密码，请使用 API Key 字段");
  }
  if (baseUrl.includes("#")) {
    throw new ProviderPresetInputError("接口地址不能包含片段（#）");
  }
  return baseUrl;
}

function parseModelIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_MODEL_COUNT) {
    throw new ProviderPresetInputError(`模型列表必须是 1–${MAX_MODEL_COUNT} 项的数组`);
  }
  const modelIds = value.map((item) => {
    const modelId = typeof item === "string" ? item.trim() : "";
    if (!modelId || modelId.length > MAX_MODEL_ID_LENGTH || hasControlCharacter(modelId)) {
      throw new ProviderPresetInputError(
        `每个模型 ID 需为 1–${MAX_MODEL_ID_LENGTH} 个字符的字符串，且不含控制字符`,
      );
    }
    return modelId;
  });
  const duplicated = modelIds.find((modelId, index) => modelIds.indexOf(modelId) !== index);
  if (duplicated !== undefined) {
    throw new ProviderPresetInputError(`模型 ID 重复：${duplicated}`);
  }
  return modelIds;
}

function parseDefaultModelId(value: unknown, modelIds: readonly string[]): string {
  if (value === undefined || value === null) return modelIds[0]!;
  const defaultModelId = typeof value === "string" ? value.trim() : undefined;
  if (defaultModelId === undefined || !modelIds.includes(defaultModelId)) {
    throw new ProviderPresetInputError("默认模型必须是模型列表中的一项");
  }
  return defaultModelId;
}

/** Key 会被客户端放进请求头，空白与控制字符会让请求失败或被注入，因此拒绝而不是静默裁剪。 */
function parseApiKey(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_API_KEY_LENGTH ||
    /\s/.test(value) ||
    hasControlCharacter(value)
  ) {
    throw new ProviderPresetInputError(
      `API Key 需为 1–${MAX_API_KEY_LENGTH} 个字符且不含空白与控制字符；不设置请省略该字段，清除请传 null`,
    );
  }
  return value;
}

/** 上游探测的输入：地址与协议同模型配置的约束，Key 与保存时的 Key 约束一致。 */
interface ProviderProbeInput {
  apiType: ProviderPresetApiType;
  baseUrl: string;
  apiKey: string | null;
  /** 未提交 Key 时改用该配置已保存的 Key，前提是地址没有改动。 */
  presetId: string | null;
}

export function parseProviderProbeInput(body: unknown): ProviderProbeInput {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ProviderPresetInputError("请求体必须是 JSON 对象");
  }
  const fields = body as Record<string, unknown>;
  if (
    fields.presetId !== undefined &&
    fields.presetId !== null &&
    typeof fields.presetId !== "string"
  ) {
    throw new ProviderPresetInputError("presetId 必须是字符串");
  }
  return {
    apiType: parseApiType(fields.apiType),
    baseUrl: parseBaseUrl(fields.baseUrl),
    apiKey: parseApiKey(fields.apiKey) ?? null,
    presetId: fields.presetId ?? null,
  };
}

export function parseProviderPresetInput(body: unknown): ProviderPresetInput {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ProviderPresetInputError("请求体必须是 JSON 对象");
  }
  const fields = body as Record<string, unknown>;
  const name = parseName(fields.name);
  const apiType = parseApiType(fields.apiType);
  const baseUrl = parseBaseUrl(fields.baseUrl);
  const modelIds = parseModelIds(fields.modelIds);
  return {
    name,
    apiType,
    baseUrl,
    modelIds,
    defaultModelId: parseDefaultModelId(fields.defaultModelId, modelIds),
    apiKey: parseApiKey(fields.apiKey),
    ...(fields.modelSettings !== undefined
      ? { modelSettings: parseModelSettings(fields.modelSettings, modelIds) }
      : {}),
  };
}
