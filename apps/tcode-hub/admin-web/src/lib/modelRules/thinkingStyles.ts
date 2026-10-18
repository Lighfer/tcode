/** 思考请求写法目录：每种写法对应一类上游接口约定，并能按档位生成客户端使用的映射表达式。 */
import type { ProviderPresetApiType } from "../../api/types.js";

export type ThinkingMode = "off" | "toggle" | "levels";

const CHAT = "openai-chat-completions" as const;
const RESPONSES = "openai-responses" as const;
const ANTHROPIC = "anthropic-messages" as const;

const INPUT = "reasoningLevel";

/** 档位由低到高的固定顺序；列表按此排序，未知档位排在最后并保持原有相对顺序。 */
const LEVEL_ORDER: readonly string[] = [
  "disabled",
  "none",
  "enabled",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

const LEVEL_NAMES: Readonly<Record<string, string>> = {
  disabled: "关闭",
  none: "无",
  enabled: "开启",
  minimal: "极低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "超高",
  max: "最高",
};

/** 档位的展示名：已知档位附中文，其余原样显示。 */
export function levelLabel(level: string): string {
  const name = Object.hasOwn(LEVEL_NAMES, level) ? LEVEL_NAMES[level] : undefined;
  return name ? `${name}（${level}）` : level;
}

/** 去重并按由低到高排序。 */
export function sortLevels(levels: readonly string[]): string[] {
  const rank = (level: string) => {
    const index = LEVEL_ORDER.indexOf(level);
    return index === -1 ? LEVEL_ORDER.length : index;
  };
  return [...new Set(levels)].sort((left, right) => rank(left) - rank(right));
}

export interface ThinkingStyle {
  readonly id: string;
  readonly label: string;
  /** 适用的服务与效果，一句话。 */
  readonly summary: string;
  readonly apiTypes: readonly ProviderPresetApiType[];
  /** 支持的模式；第一项为首选。 */
  readonly modes: readonly ThinkingMode[];
  /** 分档位模式下可勾选的档位。 */
  readonly levelChoices: readonly string[];
  readonly defaultLevels: readonly string[];
  /** 按档位列表生成映射表达式。 */
  readonly build: (levels: readonly string[]) => string;
}

const TOGGLE_LEVELS = ["disabled", "enabled"] as const;
const EFFORT_CHOICES = ["disabled", "none", "minimal", "low", "medium", "high", "xhigh", "max"];
const EFFORT_DEFAULTS = ["low", "medium", "high"];

/** 写法不在目录内时，分档位模式下可勾选的档位。 */
export const GENERIC_LEVEL_CHOICES: readonly string[] = EFFORT_CHOICES;

/** 强度取值：disabled 写成 none，enabled 写成 high，其余档位原样传递。 */
function effortOf(levels: readonly string[]): string {
  let expression = INPUT;
  if (levels.includes("enabled")) expression = `${INPUT} == "enabled" ? "high" : ${expression}`;
  if (levels.includes("disabled")) expression = `${INPUT} == "disabled" ? "none" : ${expression}`;
  return expression;
}

/** 不含关闭档位的强度取值，用于关闭已由单独分支处理的写法。 */
function activeEffortOf(levels: readonly string[]): string {
  return effortOf(levels.filter((level) => level !== "disabled"));
}

/** 有关闭档位时先判断关闭分支，否则只剩开启分支。 */
function withOffBranch(levels: readonly string[], off: string, on: string): string {
  return levels.includes("disabled") ? `${INPUT} == "disabled" ? ${off} : ${on}` : on;
}

const THINKING_DISABLED = '{"thinking": {"type": "disabled"}}';

const BUDGET_TOKENS: Readonly<Record<string, number>> = {
  minimal: 1024,
  low: 2048,
  medium: 8192,
  enabled: 8192,
  high: 16384,
};

/** 按档位给出思考预算：最后一个档位作为兜底分支，其余逐档比较。 */
function budgetOf(levels: readonly string[]): string {
  const active = levels.filter((level) => level !== "disabled");
  const budget = (level: string) => BUDGET_TOKENS[level] ?? BUDGET_TOKENS.medium!;
  if (active.length === 0) return String(BUDGET_TOKENS.medium);
  const last = active.at(-1)!;
  return active
    .slice(0, -1)
    .reduceRight(
      (rest, level) => `${INPUT} == "${level}" ? ${budget(level)} : ${rest}`,
      String(budget(last)),
    );
}

export const THINKING_STYLES: readonly ThinkingStyle[] = [
  {
    id: "reasoning-effort",
    label: "reasoning_effort 字段",
    summary:
      "OpenAI 标准写法，请求体顶层带 reasoning_effort；适用于 GPT-5 / o 系列、gpt-oss 以及多数兼容网关。",
    apiTypes: [CHAT],
    modes: ["levels", "toggle"],
    levelChoices: EFFORT_CHOICES,
    defaultLevels: EFFORT_DEFAULTS,
    build: (levels) => `{"reasoning_effort": ${effortOf(levels)}}`,
  },
  {
    id: "kwargs-enable-thinking",
    label: "chat_template_kwargs.enable_thinking",
    summary: "vLLM / SGLang 的对话模板开关；适用于自建的 Qwen3、GLM-4.5 及以上等混合思考模型。",
    apiTypes: [CHAT],
    modes: ["toggle"],
    levelChoices: [],
    defaultLevels: TOGGLE_LEVELS,
    build: () => `{"chat_template_kwargs": {"enable_thinking": ${INPUT} == "enabled"}}`,
  },
  {
    id: "kwargs-thinking",
    label: "chat_template_kwargs.thinking",
    summary: "vLLM / SGLang 的对话模板开关；适用于自建的 DeepSeek-V3.1 及以上等模型。",
    apiTypes: [CHAT],
    modes: ["toggle"],
    levelChoices: [],
    defaultLevels: TOGGLE_LEVELS,
    build: () => `{"chat_template_kwargs": {"thinking": ${INPUT} == "enabled"}}`,
  },
  {
    id: "enable-thinking",
    label: "enable_thinking 字段",
    summary: "请求体顶层带 enable_thinking；阿里云百炼的 Qwen3 系列写法。",
    apiTypes: [CHAT],
    modes: ["toggle"],
    levelChoices: [],
    defaultLevels: TOGGLE_LEVELS,
    build: () => `{"enable_thinking": ${INPUT} == "enabled"}`,
  },
  {
    id: "thinking-type",
    label: "thinking.type 字段",
    summary: "请求体带 thinking: { type: enabled | disabled }；GLM、Kimi、MiMo 等官方接口使用。",
    apiTypes: [CHAT, ANTHROPIC],
    modes: ["toggle"],
    levelChoices: [],
    defaultLevels: TOGGLE_LEVELS,
    build: () => `{"thinking": {"type": ${INPUT} == "enabled" ? "enabled" : "disabled"}}`,
  },
  {
    id: "deepseek-effort",
    label: "DeepSeek 思考强度",
    summary: "thinking.type 控制开关，reasoning_effort 控制强度；DeepSeek V4 官方写法。",
    apiTypes: [CHAT],
    modes: ["levels", "toggle"],
    levelChoices: ["disabled", "low", "medium", "high", "xhigh", "max"],
    defaultLevels: ["disabled", "low", "high", "max"],
    build: (levels) =>
      withOffBranch(
        levels,
        THINKING_DISABLED,
        `{"thinking": {"type": "enabled"}, "reasoning_effort": ${activeEffortOf(levels)}}`,
      ),
  },
  {
    id: "reasoning-effort-object",
    label: "reasoning.effort 字段",
    summary: "Responses 接口写法：reasoning: { effort }；OpenAI Responses 及兼容服务使用。",
    apiTypes: [RESPONSES, CHAT],
    modes: ["levels", "toggle"],
    levelChoices: EFFORT_CHOICES,
    defaultLevels: EFFORT_DEFAULTS,
    build: (levels) => `{"reasoning": {"effort": ${effortOf(levels)}}}`,
  },
  {
    id: "anthropic-adaptive",
    label: "自适应思考 + 强度",
    summary: "thinking.type 为 adaptive，强度写入 output_config.effort；Claude 新一代模型使用。",
    apiTypes: [ANTHROPIC],
    modes: ["levels", "toggle"],
    levelChoices: ["disabled", "low", "medium", "high", "xhigh", "max"],
    defaultLevels: ["disabled", "low", "medium", "high"],
    build: (levels) =>
      withOffBranch(
        levels,
        THINKING_DISABLED,
        `{"thinking": {"type": "adaptive"}, "output_config": {"effort": ${activeEffortOf(levels)}}}`,
      ),
  },
  {
    id: "anthropic-enabled-effort",
    label: "启用思考 + 强度",
    summary:
      "thinking.type 为 enabled，强度写入 output_config.effort；DeepSeek、Qwen 的 Claude 兼容接口使用。",
    apiTypes: [ANTHROPIC],
    modes: ["levels", "toggle"],
    levelChoices: ["disabled", "low", "medium", "high", "xhigh", "max"],
    defaultLevels: ["disabled", "low", "medium", "high"],
    build: (levels) =>
      withOffBranch(
        levels,
        THINKING_DISABLED,
        `{"thinking": {"type": "enabled"}, "output_config": {"effort": ${activeEffortOf(levels)}}}`,
      ),
  },
  {
    id: "anthropic-budget",
    label: "思考预算（budget_tokens）",
    summary:
      "thinking 带 budget_tokens，按档位给出 token 预算；Claude 3.7 / 4 系列的扩展思考。预算必须小于最大输出。",
    apiTypes: [ANTHROPIC],
    modes: ["levels", "toggle"],
    levelChoices: ["disabled", "minimal", "low", "medium", "high"],
    defaultLevels: ["disabled", "low", "medium", "high"],
    build: (levels) =>
      withOffBranch(
        levels,
        THINKING_DISABLED,
        `{"thinking": {"type": "enabled", "budget_tokens": ${budgetOf(levels)}}}`,
      ),
  },
  {
    id: "anthropic-effort-only",
    label: "仅强度（output_config.effort）",
    summary: "只发送 output_config.effort，不带 thinking 字段；Kimi K3 的 Claude 兼容接口使用。",
    apiTypes: [ANTHROPIC],
    modes: ["levels"],
    levelChoices: ["low", "medium", "high", "xhigh", "max"],
    defaultLevels: EFFORT_DEFAULTS,
    build: () => `{"output_config": {"effort": ${INPUT}}}`,
  },
  {
    id: "none",
    label: "不发送思考参数",
    summary: "请求里不带任何思考相关字段，由服务端按默认行为处理。",
    apiTypes: [CHAT, RESPONSES, ANTHROPIC],
    modes: ["off"],
    levelChoices: [],
    defaultLevels: ["disabled"],
    build: () => "{}",
  },
];

const STYLES_BY_ID = new Map(THINKING_STYLES.map((style) => [style.id, style]));

export function thinkingStyleById(id: string): ThinkingStyle | undefined {
  return STYLES_BY_ID.get(id);
}

/** 各接口类型切换模式时默认采用的写法。 */
export const DEFAULT_STYLE_IDS: Readonly<
  Record<ProviderPresetApiType, Readonly<Record<Exclude<ThinkingMode, "off">, string>>>
> = {
  [CHAT]: { levels: "reasoning-effort", toggle: "kwargs-enable-thinking" },
  [RESPONSES]: { levels: "reasoning-effort-object", toggle: "reasoning-effort-object" },
  [ANTHROPIC]: { levels: "anthropic-adaptive", toggle: "anthropic-adaptive" },
};
