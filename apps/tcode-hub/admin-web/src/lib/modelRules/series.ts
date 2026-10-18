/**
 * 模型系列与一键配置方案。
 * 方案分两类：照搬客户端对某个官方参考模型的默认值（思考方式与能力开关），
 * 或按 vLLM / SGLang 等自建推理服务的通用约定设置思考写法。方案只改这些字段，不动上下文与输出长度。
 * 参考模型的默认值与通用默认值没有差别的接口类型下不提供照搬方案，避免套用后什么都不会变。
 */
import type { ProviderPresetApiType } from "../../api/types.js";
import type { BuiltinRules, ModelIdentity } from "./builtinRules.js";
import {
  builtinParameters,
  diffOverrides,
  genericParameters,
  type ModelParameters,
} from "./parameters.js";
import { configureThinking } from "./thinking.js";
import type { ThinkingMode } from "./thinkingStyles.js";

/** 自建推理服务的思考写法约定。 */
export interface SelfHostedConvention {
  readonly styleId: string;
  readonly mode: ThinkingMode;
  readonly levels?: readonly string[];
  /** 该约定是否有对应模型的公开部署文档；false 表示沿用同类模型的约定，尚未在实际服务上验证。 */
  readonly documented: boolean;
}

export interface SeriesFamily {
  readonly id: string;
  readonly label: string;
  readonly vendor: string;
  readonly pattern: RegExp;
  /** 客户端内置规则中该系列的代表模型，用来照搬官方接口的配置。 */
  readonly reference?: string;
  readonly selfHosted?: SelfHostedConvention;
}

const QWEN_KWARGS: SelfHostedConvention = {
  styleId: "kwargs-enable-thinking",
  mode: "toggle",
  documented: true,
};
const DEEPSEEK_KWARGS: SelfHostedConvention = {
  styleId: "kwargs-thinking",
  mode: "toggle",
  documented: true,
};

/** 先匹配更具体的系列：Qwen3.8 / 3.5 必须排在 Qwen3 之前。 */
export const SERIES_FAMILIES: readonly SeriesFamily[] = [
  {
    id: "qwen3.8",
    label: "Qwen3.8",
    vendor: "通义千问",
    pattern: /qwen[-_ ]?3\.8/i,
    reference: "qwen3.8-max",
    selfHosted: { ...QWEN_KWARGS, documented: false },
  },
  {
    id: "qwen3.6-3.7",
    label: "Qwen3.6 / 3.7",
    vendor: "通义千问",
    pattern: /qwen[-_ ]?3\.[67]/i,
    reference: "qwen3.7-max",
  },
  {
    id: "qwen3.5",
    label: "Qwen3.5",
    vendor: "通义千问",
    pattern: /qwen[-_ ]?3\.5/i,
    reference: "qwen3.5-plus",
    selfHosted: { ...QWEN_KWARGS, documented: false },
  },
  {
    id: "qwen3",
    label: "Qwen3",
    vendor: "通义千问",
    pattern: /qwen[-_ ]?3(?![.\d])/i,
    selfHosted: QWEN_KWARGS,
  },
  {
    id: "deepseek-v4",
    label: "DeepSeek V4",
    vendor: "DeepSeek",
    pattern: /deepseek[-_ ]?(?:v4|flash|pro)/i,
    reference: "deepseek-v4-pro",
    selfHosted: { ...DEEPSEEK_KWARGS, documented: false },
  },
  {
    id: "deepseek-v3",
    label: "DeepSeek V3.x",
    vendor: "DeepSeek",
    pattern: /deepseek[-_ ]?(?:v3|chat|reasoner)/i,
    selfHosted: DEEPSEEK_KWARGS,
  },
  {
    id: "glm-5",
    label: "GLM-5",
    vendor: "智谱 GLM",
    pattern: /glm[-_ ]?5/i,
    reference: "glm-5.2",
    selfHosted: { ...QWEN_KWARGS, documented: false },
  },
  {
    id: "glm-4",
    label: "GLM-4.x",
    vendor: "智谱 GLM",
    pattern: /glm[-_ ]?4/i,
    reference: "glm-4.7",
    selfHosted: QWEN_KWARGS,
  },
  {
    id: "kimi",
    label: "Kimi",
    vendor: "Kimi",
    pattern: /kimi|moonshot|^k[23](?:-|$)/i,
    reference: "kimi-k3",
  },
  {
    id: "minimax",
    label: "MiniMax",
    vendor: "MiniMax",
    pattern: /minimax/i,
    reference: "minimax-m3",
  },
  { id: "mimo", label: "MiMo", vendor: "小米 MiMo", pattern: /mimo/i, reference: "mimo-v2.5-pro" },
  {
    id: "gpt-oss",
    label: "gpt-oss",
    vendor: "OpenAI",
    pattern: /gpt[-_ ]?oss/i,
    selfHosted: {
      styleId: "reasoning-effort",
      mode: "levels",
      levels: ["low", "medium", "high"],
      documented: true,
    },
  },
  {
    id: "gpt",
    label: "GPT-5 / o 系列",
    vendor: "OpenAI",
    pattern: /(?:^|[/_ -])(?:gpt[-_ ]?\d|o[1-9](?:-|$))/i,
    reference: "gpt-5.6",
  },
  {
    id: "claude",
    label: "Claude",
    vendor: "Anthropic",
    pattern: /claude|opus|sonnet|haiku/i,
    reference: "claude-sonnet-5",
  },
  { id: "grok", label: "Grok", vendor: "xAI", pattern: /grok/i, reference: "grok-4.6" },
];

export function familyOf(modelId: string): SeriesFamily | undefined {
  return SERIES_FAMILIES.find((family) => family.pattern.test(modelId));
}

export interface SeriesRecipe {
  readonly id: string;
  readonly kind: "builtin" | "self-hosted";
  readonly family: SeriesFamily;
  readonly label: string;
  /** 方案会改动哪些内容、依据是什么。 */
  readonly hint: string;
}

const CHAT: ProviderPresetApiType = "openai-chat-completions";

function builtinRecipe(family: SeriesFamily, reference: string): SeriesRecipe {
  return {
    id: `${family.id}:builtin`,
    kind: "builtin",
    family,
    label: `${family.label}｜官方接口的配置`,
    hint: `照搬客户端对 ${reference} 的默认值：思考方式与档位，以及图片、视频、音频、PDF、工具调用等能力开关；上下文窗口与最大输出长度不变。`,
  };
}

function selfHostedRecipe(family: SeriesFamily, convention: SelfHostedConvention): SeriesRecipe {
  const basis = convention.documented
    ? "依据该系列在 vLLM / SGLang 上的公开部署约定"
    : "沿用同类模型在 vLLM / SGLang 上的约定，尚未在该系列的实际服务上验证，请以部署文档为准";
  return {
    id: `${family.id}:self-hosted`,
    kind: "self-hosted",
    family,
    label: `${family.label}｜自建 vLLM / SGLang`,
    hint: `只设置思考方式与档位，${basis}。`,
  };
}

/** 照搬方案从参考模型带过来的字段：思考方式与能力开关，不含容量与输出设置。 */
function recipeFields(source: ModelParameters): Partial<ModelParameters> {
  return {
    supportsImage: source.supportsImage,
    maxImages: source.maxImages,
    supportsVideo: source.supportsVideo,
    supportsAudio: source.supportsAudio,
    supportsPdf: source.supportsPdf,
    supportsToolCall: source.supportsToolCall,
    supportsJsonSchemaOutput: source.supportsJsonSchemaOutput,
    supportsNativeWebSearch: source.supportsNativeWebSearch,
    supportsMidConversationSystem: source.supportsMidConversationSystem,
    reasoningLevels: source.reasoningLevels,
    reasoningMap: source.reasoningMap,
  };
}

type RecipeIdentity = Omit<ModelIdentity, "modelId">;

/** 参考模型带来的字段与通用默认值有差别时，照搬才有意义。 */
function carriesSettings(
  rules: BuiltinRules,
  identity: RecipeIdentity,
  reference: string,
): boolean {
  const generic = genericParameters(rules, identity.apiType, identity.baseUrl);
  const source = builtinParameters(rules, { ...identity, modelId: reference });
  return Object.keys(diffOverrides(generic, { ...generic, ...recipeFields(source) })).length > 0;
}

/** 某接口类型与服务地址下可用的方案：自建服务的约定只对标准对话接口提供。 */
export function recipesFor(rules: BuiltinRules, identity: RecipeIdentity): SeriesRecipe[] {
  return SERIES_FAMILIES.flatMap((family) => {
    const recipes: SeriesRecipe[] = [];
    if (family.reference && carriesSettings(rules, identity, family.reference)) {
      recipes.push(builtinRecipe(family, family.reference));
    }
    if (family.selfHosted && identity.apiType === CHAT) {
      recipes.push(selfHostedRecipe(family, family.selfHosted));
    }
    return recipes;
  });
}

/** 把方案套用到当前参数上，返回新的生效参数。 */
export function applyRecipe(
  rules: BuiltinRules,
  identity: ModelIdentity,
  current: ModelParameters,
  recipe: SeriesRecipe,
): ModelParameters {
  if (recipe.kind === "builtin") {
    const reference = recipe.family.reference;
    if (!reference) throw new Error(`方案 ${recipe.id} 没有参考模型`);
    const source = builtinParameters(rules, { ...identity, modelId: reference });
    return { ...current, ...recipeFields(source) };
  }
  const convention = recipe.family.selfHosted;
  if (!convention) throw new Error(`方案 ${recipe.id} 没有自建服务约定`);
  const thinking = configureThinking(convention);
  return { ...current, reasoningLevels: thinking.levels, reasoningMap: thinking.map };
}
