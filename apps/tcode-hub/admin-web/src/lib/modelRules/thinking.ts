/** 思考配置：按求值结果识别请求写法，并在模式、档位与写法之间切换。 */
import type { ProviderPresetApiType } from "../../api/types.js";
import {
  evaluateOptionMap,
  explainExpressionError,
  normalizeExpression,
  sameOptionMap,
  stableStringify,
} from "./expression.js";
import {
  DEFAULT_STYLE_IDS,
  THINKING_STYLES,
  levelLabel,
  sortLevels,
  thinkingStyleById,
  type ThinkingMode,
  type ThinkingStyle,
} from "./thinkingStyles.js";

export interface ThinkingConfig {
  readonly levels: readonly string[];
  readonly map: string;
}

/** 当前思考配置与写法目录的关系。 */
export type ThinkingOrigin =
  | { readonly kind: "style"; readonly style: ThinkingStyle }
  /** 与客户端对未识别模型使用的通用写法一致（同时携带多种字段）。 */
  | { readonly kind: "generic" }
  /** 不在目录内，但与该模型的默认写法一致。 */
  | { readonly kind: "builtin-special" }
  | { readonly kind: "custom" };

interface ThinkingPreviewRow {
  readonly level: string;
  readonly label: string;
  /** 发给上游的请求片段（紧凑 JSON）；表达式有误时为 null。 */
  readonly request: string | null;
  readonly error?: string;
}

const TOGGLE_LEVELS = ["disabled", "enabled"] as const;

export function thinkingModeOf(levels: readonly string[]): ThinkingMode {
  if (levels.length === 1 && (levels[0] === "disabled" || levels[0] === "enabled")) return "off";
  if (levels.length === 2 && levels.includes("disabled") && levels.includes("enabled")) {
    return "toggle";
  }
  return "levels";
}

/** 每个档位的求值结果拼成指纹；表达式无法求值时返回 null。 */
function fingerprint(config: ThinkingConfig): string | null {
  try {
    return config.levels
      .map((level) => stableStringify(evaluateOptionMap(config.map, "reasoningLevel", level)))
      .join("|");
  } catch {
    return null;
  }
}

/** 在当前档位下与目录中某种写法产生相同请求的，视为该写法；文本排版不同不影响判断。 */
export function identifyThinkingStyle(config: ThinkingConfig): ThinkingStyle | null {
  const target = fingerprint(config);
  if (target === null) return null;
  return (
    THINKING_STYLES.find(
      (style) => fingerprint({ levels: config.levels, map: style.build(config.levels) }) === target,
    ) ?? null
  );
}

export function classifyThinking(
  config: ThinkingConfig,
  builtin: ThinkingConfig,
  genericMap: string,
): ThinkingOrigin {
  const style = identifyThinkingStyle(config);
  if (style) return { kind: "style", style };
  if (genericMap !== "" && normalizeExpression(config.map) === normalizeExpression(genericMap)) {
    return { kind: "generic" };
  }
  if (sameOptionMap(config.map, builtin.map, "reasoningLevel", config.levels)) {
    return { kind: "builtin-special" };
  }
  return { kind: "custom" };
}

export function configureThinking(options: {
  styleId: string;
  mode: ThinkingMode;
  levels?: readonly string[];
}): ThinkingConfig {
  const style = thinkingStyleById(options.styleId);
  if (!style) throw new Error(`未知的思考写法：${options.styleId}`);
  if (options.mode === "off") return { levels: ["disabled"], map: "{}" };
  const requested =
    options.levels && options.levels.length > 0 ? options.levels : style.defaultLevels;
  const levels = options.mode === "toggle" ? [...TOGGLE_LEVELS] : sortLevels(requested);
  return { levels, map: style.build(levels) };
}

/** 某接口类型在某模式下可选的写法。 */
export function stylesFor(apiType: ProviderPresetApiType, mode: ThinkingMode): ThinkingStyle[] {
  return THINKING_STYLES.filter(
    (style) => style.apiTypes.includes(apiType) && style.modes.includes(mode),
  );
}

/** 切换模式：当前写法支持目标模式就沿用，否则换成该接口类型的默认写法。 */
export function changeThinkingMode(
  current: ThinkingConfig,
  origin: ThinkingOrigin,
  mode: ThinkingMode,
  apiType: ProviderPresetApiType,
): ThinkingConfig {
  if (mode === thinkingModeOf(current.levels)) return current;
  if (mode === "off") return configureThinking({ styleId: "none", mode });
  const kept =
    origin.kind === "style" &&
    origin.style.modes.includes(mode) &&
    origin.style.apiTypes.includes(apiType)
      ? origin.style
      : undefined;
  const styleId = kept?.id ?? DEFAULT_STYLE_IDS[apiType][mode];
  return configureThinking({ styleId, mode });
}

/** 换用目录中的另一种写法：分档位时保留新写法也支持的档位，一个都不剩就用它的默认档位。 */
export function changeThinkingStyle(
  current: ThinkingConfig,
  styleId: string,
  mode: ThinkingMode,
): ThinkingConfig {
  const style = thinkingStyleById(styleId);
  const kept = style ? current.levels.filter((level) => style.levelChoices.includes(level)) : [];
  return configureThinking({ styleId, mode, levels: kept });
}

/** 修改档位：目录内写法按新档位重新生成映射，其余写法保留原映射。 */
export function changeThinkingLevels(
  current: ThinkingConfig,
  origin: ThinkingOrigin,
  levels: readonly string[],
): ThinkingConfig {
  const next = sortLevels(levels);
  if (next.length === 0) return current;
  if (origin.kind !== "style") return { levels: next, map: current.map };
  if (!origin.style.modes.includes("levels")) return current;
  return { levels: next, map: origin.style.build(next) };
}

/** 逐档位给出实际发给上游的请求片段；表达式有误时给出原因而不是抛出。 */
export function previewThinking(config: ThinkingConfig): ThinkingPreviewRow[] {
  return config.levels.map((level) => {
    const label = levelLabel(level);
    try {
      const request = JSON.stringify(evaluateOptionMap(config.map, "reasoningLevel", level));
      return { level, label, request };
    } catch (error) {
      return {
        level,
        label,
        request: null,
        error: explainExpressionError(error, "reasoningLevel"),
      };
    }
  });
}
