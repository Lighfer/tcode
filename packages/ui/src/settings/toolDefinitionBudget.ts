import { logger } from "@/logger.js";

/** 工具定义体量占当前模型上下文达到该百分比时给出提示；用户可在界面调整。 */
const DEFAULT_TOOL_BUDGET_THRESHOLD_PERCENT = 30;
export const MIN_TOOL_BUDGET_THRESHOLD_PERCENT = 5;
export const MAX_TOOL_BUDGET_THRESHOLD_PERCENT = 90;

/** 键名带版本号：以后调整保存格式时可以并存迁移，不会误读旧值。 */
const TOOL_BUDGET_THRESHOLD_STORAGE_KEY = "tcode:toolDefinitionBudget:v1";

/** 阈值偏好使用的最小存储接口；测试注入内存实现，运行时使用浏览器 localStorage。 */
interface ToolBudgetStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 一组 MCP 服务器（或某个插件下的服务器）的工具定义汇总。 */
export interface ToolDefinitionSummary {
  /** 已测得体量的服务器数量 */
  measuredServerCount: number;
  /** 有工具但尚未测得体量的服务器数量（旧版 CLI、工具表尚未取得） */
  unmeasuredServerCount: number;
  /** 已测得体量的服务器的工具总数，与 tokens 同一口径 */
  toolCount: number;
  /** 仅累加已测得的服务器；未测得的服务器不按 0 计入 */
  tokens: number;
}

interface ToolDefinitionBudgetAssessment {
  /** 工具定义占上下文窗口的百分比，保留一位小数 */
  percent: number;
  /** 是否达到阈值；用原始比例判断，不受展示用的小数取整影响 */
  exceeds: boolean;
}

/**
 * 汇总一组服务器的工具定义体量。
 *
 * 没有任何服务器测得体量时返回 null，界面据此不显示体量，避免把"尚未测得"展示成 0。
 */
export function summarizeToolDefinitions(
  items: ReadonlyArray<{ toolCount?: number; toolDefinitionTokens?: number }>,
): ToolDefinitionSummary | null {
  let measuredServerCount = 0;
  let unmeasuredServerCount = 0;
  let toolCount = 0;
  let tokens = 0;

  for (const item of items) {
    if (typeof item.toolDefinitionTokens === "number") {
      measuredServerCount += 1;
      tokens += item.toolDefinitionTokens;
      // 工具数与体量使用同一口径（都只含已测得的服务器），避免"N 个工具约 X tokens"前后对不上。
      toolCount += item.toolCount ?? 0;
    } else if ((item.toolCount ?? 0) > 0) {
      unmeasuredServerCount += 1;
    }
  }

  if (measuredServerCount === 0) {
    return null;
  }

  return { measuredServerCount, unmeasuredServerCount, toolCount, tokens };
}

/**
 * 判断工具定义体量相对当前模型上下文窗口是否偏大。
 *
 * 上下文窗口未知（没有激活任务、模型尚未上报）或体量为 0 时返回 null：
 * 不猜测窗口大小，界面只显示绝对值。
 */
export function assessToolDefinitionBudget(input: {
  tokens: number;
  contextWindow: number | null | undefined;
  thresholdPercent: number;
}): ToolDefinitionBudgetAssessment | null {
  const { tokens, contextWindow, thresholdPercent } = input;

  if (!Number.isFinite(tokens) || tokens <= 0) {
    return null;
  }

  if (contextWindow == null || !Number.isFinite(contextWindow) || contextWindow <= 0) {
    return null;
  }

  const rawPercent = (tokens / contextWindow) * 100;

  return {
    percent: Math.round(rawPercent * 10) / 10,
    exceeds: rawPercent >= thresholdPercent,
  };
}

/** 把用户输入或存储中的阈值收敛为允许范围内的整数百分比；无法解析时使用默认值。 */
export function normalizeToolBudgetThresholdPercent(value: unknown): number {
  const parsed =
    typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;

  if (!Number.isFinite(parsed)) {
    return DEFAULT_TOOL_BUDGET_THRESHOLD_PERCENT;
  }

  return Math.min(
    MAX_TOOL_BUDGET_THRESHOLD_PERCENT,
    Math.max(MIN_TOOL_BUDGET_THRESHOLD_PERCENT, Math.round(parsed)),
  );
}

function resolveDefaultStorage(): ToolBudgetStorage | undefined {
  return typeof localStorage === "undefined" ? undefined : localStorage;
}

/** 读取本机保存的提示阈值；存储不可用或内容无效时回落默认值，并记录原因。 */
export function readToolBudgetThresholdPercent(
  storage: ToolBudgetStorage | undefined = resolveDefaultStorage(),
): number {
  if (!storage) {
    return DEFAULT_TOOL_BUDGET_THRESHOLD_PERCENT;
  }

  try {
    const stored = storage.getItem(TOOL_BUDGET_THRESHOLD_STORAGE_KEY);
    return stored === null
      ? DEFAULT_TOOL_BUDGET_THRESHOLD_PERCENT
      : normalizeToolBudgetThresholdPercent(stored);
  } catch (error) {
    logger.warn("读取工具定义体量提示阈值失败，使用默认值", {
      defaultPercent: DEFAULT_TOOL_BUDGET_THRESHOLD_PERCENT,
      error: error instanceof Error ? error.message : String(error),
    });
    return DEFAULT_TOOL_BUDGET_THRESHOLD_PERCENT;
  }
}

/** 保存提示阈值到本机；存储不可用时记录原因，不影响设置页其余功能。 */
export function writeToolBudgetThresholdPercent(
  percent: number,
  storage: ToolBudgetStorage | undefined = resolveDefaultStorage(),
): void {
  if (!storage) {
    return;
  }

  const normalized = normalizeToolBudgetThresholdPercent(percent);

  try {
    storage.setItem(TOOL_BUDGET_THRESHOLD_STORAGE_KEY, String(normalized));
  } catch (error) {
    logger.warn("保存工具定义体量提示阈值失败，本次调整仅在当前页面生效", {
      percent: normalized,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
