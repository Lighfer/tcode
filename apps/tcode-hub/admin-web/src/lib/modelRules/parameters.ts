/**
 * 模型的有效参数与差异：默认值来自客户端内置规则，Hub 只保存与默认值不同的字段。
 * 覆盖值按子字段叠加（与客户端一致），所以改回默认值的字段必须从覆盖值里剔除。
 */
import type { HubModelSettings } from "@tcode/shared/hub-model-settings";
import type { ProviderPresetApiType } from "../../api/types.js";
import type { BuiltinRules, ModelIdentity } from "./builtinRules.js";
import { sameOptionMap } from "./expression.js";

/** 一个模型生效的完整参数。 */
export interface ModelParameters {
  readonly enabled: boolean;
  readonly contextWindow: number;
  readonly maxOutputTokens: number;
  /** 把输出长度写入请求的映射表达式。 */
  readonly outputMap: string;
  readonly supportsImage: boolean;
  /** 单次请求最多图片数；null 表示不限。 */
  readonly maxImages: number | null;
  readonly supportsVideo: boolean;
  readonly supportsAudio: boolean;
  readonly supportsPdf: boolean;
  readonly supportsToolCall: boolean;
  readonly supportsJsonSchemaOutput: boolean;
  readonly supportsNativeWebSearch: boolean;
  readonly supportsMidConversationSystem: boolean;
  readonly reasoningLevels: readonly string[];
  /** 把思考档位写入请求的映射表达式。 */
  readonly reasoningMap: string;
}

/** 编辑界面里可以单独“已修改 / 恢复默认”的条目。 */
export type ParameterItem =
  | "enabled"
  | "contextWindow"
  | "maxOutputTokens"
  | "outputMap"
  | "images"
  | "supportsVideo"
  | "supportsAudio"
  | "supportsPdf"
  | "supportsToolCall"
  | "supportsJsonSchemaOutput"
  | "supportsNativeWebSearch"
  | "supportsMidConversationSystem"
  | "thinking";

const ITEM_ORDER: readonly ParameterItem[] = [
  "enabled",
  "contextWindow",
  "maxOutputTokens",
  "outputMap",
  "images",
  "supportsVideo",
  "supportsAudio",
  "supportsPdf",
  "supportsToolCall",
  "supportsJsonSchemaOutput",
  "supportsNativeWebSearch",
  "supportsMidConversationSystem",
  "thinking",
];

export const ITEM_LABELS: Readonly<Record<ParameterItem, string>> = {
  enabled: "启用此模型",
  contextWindow: "上下文窗口",
  maxOutputTokens: "最大输出长度",
  outputMap: "输出长度的请求写法",
  images: "图片输入",
  supportsVideo: "视频输入",
  supportsAudio: "音频输入",
  supportsPdf: "PDF 输入",
  supportsToolCall: "工具调用",
  supportsJsonSchemaOutput: "结构化输出",
  supportsNativeWebSearch: "原生联网搜索",
  supportsMidConversationSystem: "对话中系统消息",
  thinking: "思考",
};

/** 与覆盖值一一对应的布尔字段。 */
const FLAG_KEYS = [
  "enabled",
  "supportsVideo",
  "supportsAudio",
  "supportsPdf",
  "supportsToolCall",
  "supportsJsonSchemaOutput",
  "supportsNativeWebSearch",
  "supportsMidConversationSystem",
] as const satisfies readonly (keyof ModelParameters & keyof HubModelSettings)[];

function fail(modelId: string, field: string): never {
  throw new Error(`内置模型规则缺少 ${field}（模型 ${modelId}）`);
}

/** 客户端按该身份解析出的默认参数；规则文件缺字段说明文件已损坏，直接报错。 */
export function builtinParameters(rules: BuiltinRules, identity: ModelIdentity): ModelParameters {
  const config = rules.config(identity);
  const properties = config.properties ?? {};
  const input = properties.inputFormat ?? {};
  const reasoning = config.optionSpecs?.reasoningLevel;
  const output = config.optionSpecs?.maxOutputTokens;
  const { modelId } = identity;
  const supportsImage = input.supportsImage ?? false;
  if (properties.contextWindow == null) fail(modelId, "contextWindow");
  if (output?.max == null) fail(modelId, "maxOutputTokens.max");
  if (output.map == null) fail(modelId, "maxOutputTokens.map");
  if (reasoning?.values == null) fail(modelId, "reasoningLevel.values");
  if (reasoning.map == null) fail(modelId, "reasoningLevel.map");
  return {
    enabled: config.enabled ?? true,
    contextWindow: properties.contextWindow,
    maxOutputTokens: output.max,
    outputMap: output.map,
    supportsImage,
    maxImages: supportsImage ? (input.maxImages ?? null) : null,
    supportsVideo: input.supportsVideo ?? false,
    supportsAudio: input.supportsAudio ?? false,
    supportsPdf: input.supportsPdf ?? false,
    supportsToolCall: properties.supportsToolCall ?? false,
    supportsJsonSchemaOutput: properties.supportsJsonSchemaOutput ?? false,
    supportsNativeWebSearch: properties.supportsNativeWebSearch ?? false,
    supportsMidConversationSystem: properties.supportsMidConversationSystem ?? false,
    reasoningLevels: [...reasoning.values],
    reasoningMap: reasoning.map,
  };
}

/** 取通用默认值用的占位模型 ID：不会被任何具体的内置规则识别。 */
const GENERIC_MODEL_ID = "tcode-generic-probe-model";

/** 客户端对未识别模型使用的通用默认参数；服务地址会影响按地址匹配的通用规则。 */
export function genericParameters(
  rules: BuiltinRules,
  apiType: ProviderPresetApiType,
  baseUrl = "",
): ModelParameters {
  return builtinParameters(rules, { modelId: GENERIC_MODEL_ID, apiType, baseUrl });
}

/** 客户端对未识别模型使用的通用思考写法。 */
export function genericThinkingMap(rules: BuiltinRules, apiType: ProviderPresetApiType): string {
  return genericParameters(rules, apiType).reasoningMap;
}

/** 只有开 / 关两种取值的条目。 */
export type FlagKey = (typeof FLAG_KEYS)[number];

function overriddenFlags(overrides: HubModelSettings): Partial<Pick<ModelParameters, FlagKey>> {
  const flags: Partial<Record<FlagKey, boolean>> = {};
  for (const key of FLAG_KEYS) if (overrides[key] !== undefined) flags[key] = overrides[key];
  return flags;
}

/** 把覆盖值叠加到默认参数上，得到生效参数。 */
export function applyOverrides(
  builtin: ModelParameters,
  overrides: HubModelSettings,
): ModelParameters {
  const supportsImage = overrides.supportsImage ?? builtin.supportsImage;
  const maxImages = overrides.maxImages === undefined ? builtin.maxImages : overrides.maxImages;
  return {
    ...builtin,
    ...overriddenFlags(overrides),
    contextWindow: overrides.contextWindow ?? builtin.contextWindow,
    supportsImage,
    maxImages: supportsImage ? maxImages : null,
    maxOutputTokens: overrides.maxOutputTokens?.max ?? builtin.maxOutputTokens,
    outputMap: overrides.maxOutputTokens?.map ?? builtin.outputMap,
    reasoningLevels: overrides.reasoningLevel?.values ?? builtin.reasoningLevels,
    reasoningMap: overrides.reasoningLevel?.map ?? builtin.reasoningMap,
  };
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/** 生效参数与默认参数的差异：只保留不同的字段，等价的表达式视为相同。 */
export function diffOverrides(
  builtin: ModelParameters,
  effective: ModelParameters,
): HubModelSettings {
  const diff: Record<string, unknown> = {};
  for (const key of FLAG_KEYS) if (effective[key] !== builtin[key]) diff[key] = effective[key];
  if (effective.contextWindow !== builtin.contextWindow)
    diff.contextWindow = effective.contextWindow;

  if (effective.supportsImage !== builtin.supportsImage)
    diff.supportsImage = effective.supportsImage;
  if (effective.supportsImage) {
    const builtinMax = builtin.supportsImage ? builtin.maxImages : null;
    if (effective.maxImages !== builtinMax) diff.maxImages = effective.maxImages;
  }

  const output: Record<string, unknown> = {};
  if (effective.maxOutputTokens !== builtin.maxOutputTokens) output.max = effective.maxOutputTokens;
  if (
    !sameOptionMap(builtin.outputMap, effective.outputMap, "maxOutputTokens", [
      effective.maxOutputTokens,
    ])
  ) {
    output.map = effective.outputMap;
  }
  if (Object.keys(output).length) diff.maxOutputTokens = output;

  const reasoning: Record<string, unknown> = {};
  if (!sameList(builtin.reasoningLevels, effective.reasoningLevels))
    reasoning.values = [...effective.reasoningLevels];
  if (
    !sameOptionMap(
      builtin.reasoningMap,
      effective.reasoningMap,
      "reasoningLevel",
      effective.reasoningLevels,
    )
  ) {
    reasoning.map = effective.reasoningMap;
  }
  if (Object.keys(reasoning).length) diff.reasoningLevel = reasoning;
  return diff as HubModelSettings;
}

/** 覆盖值里已经改动的条目，按界面顺序排列。 */
export function modifiedItems(overrides: HubModelSettings): ParameterItem[] {
  const present = new Set<ParameterItem>();
  for (const key of FLAG_KEYS) if (overrides[key] !== undefined) present.add(key);
  if (overrides.contextWindow !== undefined) present.add("contextWindow");
  if (overrides.maxOutputTokens?.max !== undefined) present.add("maxOutputTokens");
  if (overrides.maxOutputTokens?.map !== undefined) present.add("outputMap");
  if (overrides.supportsImage !== undefined || overrides.maxImages !== undefined)
    present.add("images");
  if (
    overrides.reasoningLevel?.values !== undefined ||
    overrides.reasoningLevel?.map !== undefined
  ) {
    present.add("thinking");
  }
  return ITEM_ORDER.filter((item) => present.has(item));
}

/** 把某个条目恢复为默认值：只清除该条目对应的子字段，不留下空对象。 */
export function restoreItem(overrides: HubModelSettings, item: ParameterItem): HubModelSettings {
  const next: Record<string, unknown> = { ...overrides };
  switch (item) {
    case "images":
      delete next.supportsImage;
      delete next.maxImages;
      break;
    case "thinking":
      delete next.reasoningLevel;
      break;
    case "maxOutputTokens":
    case "outputMap": {
      // 只清除要恢复的子字段，另一个子字段的覆盖值保留。
      const { max, map } = overrides.maxOutputTokens ?? {};
      const kept = item === "maxOutputTokens" ? { map } : { max };
      const entries = Object.entries(kept).filter(([, value]) => value !== undefined);
      if (entries.length) next.maxOutputTokens = Object.fromEntries(entries);
      else delete next.maxOutputTokens;
      break;
    }
    default:
      delete next[item];
  }
  return next as HubModelSettings;
}
