/**
 * 客户端的内置模型规则。
 * 直接复用客户端的规则引擎与规则文件，管理台展示的默认值与终端实际解析的结果保持一致。
 */
import {
  ModelConfigRules,
  parseTCodeBuiltinModelConfigRules,
  parseTCodeBuiltinProviderConfigRules,
  resolveProviderTemplateName,
  type ModelConfigObject,
} from "@tcode/provider";
import type { ProviderPresetApiType } from "../../api/types.js";

const SUPPORTED_API_TYPES: readonly string[] = [
  "openai-chat-completions",
  "openai-responses",
  "anthropic-messages",
];

/** 解析时使用的占位 Provider ID：Hub 下发的配置没有按 Provider 精确匹配的内置规则。 */
const PREVIEW_PROVIDER_ID = "hub:admin-preview";

/** 决定内置值的三个要素：模型 ID、接口类型与服务地址（部分规则按地址匹配）。 */
export interface ModelIdentity {
  readonly modelId: string;
  readonly apiType: ProviderPresetApiType;
  readonly baseUrl: string;
}

/** 客户端内置的服务商模板，用于给出常见服务商的模型候选。 */
export interface BuiltinTemplate {
  readonly id: string;
  readonly name: string;
  readonly apiType: ProviderPresetApiType;
  readonly baseUrl: string;
  readonly modelIds: readonly string[];
}

export interface BuiltinRules {
  readonly revision: number;
  readonly templates: readonly BuiltinTemplate[];
  /** 按身份解析出的完整配置；未命中任何具体规则时为通用兜底值。 */
  config(identity: ModelIdentity): ModelConfigObject;
  /** 是否存在针对该模型号的具体内置规则（只命中对任何模型都生效的通用规则不算）。 */
  recognizes(identity: ModelIdentity): boolean;
}

interface ReleaseConfig {
  readonly revision: number;
  readonly modelConfigRules: unknown;
  readonly providerConfigRules: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRelease(release: unknown): ReleaseConfig {
  const config = isRecord(release) ? release.config : undefined;
  if (
    !isRecord(release) ||
    typeof release.revision !== "number" ||
    !isRecord(config) ||
    !isRecord(config.modelConfigRules) ||
    !isRecord(config.providerConfigRules)
  ) {
    throw new Error("内置模型规则文件格式不正确");
  }
  return {
    revision: release.revision,
    modelConfigRules: config.modelConfigRules,
    providerConfigRules: config.providerConfigRules,
  };
}

export function createBuiltinRules(release: unknown): BuiltinRules {
  const { revision, modelConfigRules, providerConfigRules } = readRelease(release);
  const rules = parseTCodeBuiltinModelConfigRules(modelConfigRules);
  // 模型号匹配 `.*` 的规则（通用兜底与按接口类型 / 服务地址的通用规则）对任何模型都生效，不算“识别”。
  const specificRules = new ModelConfigRules(
    rules.rules().filter((rule) => !("modelMatch" in rule && rule.modelMatch === ".*")),
  );
  const templates = parseTCodeBuiltinProviderConfigRules(providerConfigRules)
    .providerTemplates.entries()
    .flatMap(([id, template]): BuiltinTemplate[] => {
      const apiType = template.config.api?.type;
      const baseUrl = template.config.api?.baseUrl;
      if (!apiType || !baseUrl || !SUPPORTED_API_TYPES.includes(apiType)) return [];
      return [
        {
          id,
          name: resolveProviderTemplateName(id, template, "zh-CN"),
          apiType: apiType as ProviderPresetApiType,
          baseUrl,
          modelIds: [...(template.config.builtinModelIds ?? [])],
        },
      ];
    });
  const resolveInput = (identity: ModelIdentity) => ({
    providerId: PREVIEW_PROVIDER_ID,
    modelId: identity.modelId,
    apiType: identity.apiType,
    baseUrl: identity.baseUrl.trim() || null,
  });
  return Object.freeze<BuiltinRules>({
    revision,
    templates,
    config: (identity) => rules.resolve(resolveInput(identity)).toJSON(),
    recognizes: (identity) =>
      Object.keys(specificRules.resolve(resolveInput(identity)).toJSON()).length > 0,
  });
}
