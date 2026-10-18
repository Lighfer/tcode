/** 使用统计的查询条件与它们到接口参数的编码；统计日期按北京时间（UTC+8）计算，与服务端一致。 */

export const USAGE_GROUP_LABELS = {
  terminal: "终端",
  day: "日期",
  model: "模型",
  provider: "供应商",
  platform: "平台",
  version: "客户端版本",
} as const;
export type UsageGroup = keyof typeof USAGE_GROUP_LABELS;

/** 服务端支持排序的全部指标，每个指标在明细表里都有对应列。 */
const USAGE_SORT_KEYS = [
  "requestCount",
  "totalTokens",
  "inputTokens",
  "outputTokens",
  "durationMs",
  "averageDurationMs",
  "errorRate",
  "errorCount",
] as const;
export type UsageSort = (typeof USAGE_SORT_KEYS)[number];
export type UsageOrder = "asc" | "desc";

export interface UsageFilters {
  /** 北京时间日期，格式 YYYY-MM-DD，含当日。 */
  from: string;
  to: string;
  groupBy: UsageGroup;
  sort: UsageSort;
  order: UsageOrder;
  page: number;
  pageSize: number;
  terminalId?: string;
  modelId?: string;
  providerId?: string;
  platform?: string;
  appVersion?: string;
}

export const USAGE_PAGE_SIZES = [25, 50, 100] as const;
const BEIJING_OFFSET_MS = 8 * 3_600_000;
export const DAY_MS = 86_400_000;

/** 北京时间的日期字符串。 */
export function beijingDate(timestampMs: number): string {
  return new Date(timestampMs + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

export type RangePreset = "today" | "last7" | "last30";

const RANGE_PRESET_DAYS: Readonly<Record<RangePreset, number>> = {
  today: 1,
  last7: 7,
  last30: 30,
};

/** 以北京时间的今天为终点、向前共 `days` 天的日期范围。 */
export function presetRange(preset: RangePreset, now: number): { from: string; to: string } {
  return {
    from: beijingDate(now - (RANGE_PRESET_DAYS[preset] - 1) * DAY_MS),
    to: beijingDate(now),
  };
}

export function defaultUsageFilters(now: number): UsageFilters {
  return {
    ...presetRange("last7", now),
    groupBy: "terminal",
    sort: "requestCount",
    order: "desc",
    page: 1,
    pageSize: USAGE_PAGE_SIZES[0],
  };
}

/** 清空日期与维度筛选，保留汇总维度、排序与分页大小。 */
export function resetUsageFilters(filters: UsageFilters, now: number): UsageFilters {
  return {
    ...presetRange("last7", now),
    groupBy: filters.groupBy,
    sort: filters.sort,
    order: filters.order,
    page: 1,
    pageSize: filters.pageSize,
  };
}

/** 日期范围偏离默认值，或任一维度筛选已选择。 */
export function hasUsageFilters(filters: UsageFilters, now: number): boolean {
  const { from, to } = presetRange("last7", now);
  return (
    filters.from !== from ||
    filters.to !== to ||
    [
      filters.terminalId,
      filters.modelId,
      filters.providerId,
      filters.platform,
      filters.appVersion,
    ].some((value) => value !== undefined)
  );
}
/** 编码为接口查询参数；未选择的可选筛选不发送。 */
export function toUsageParams(filters: UsageFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return params;
}

/** 表头排序：指标不变而方向变化，或切换到新的指标；总是回到第一页。 */
export function withSort(filters: UsageFilters, sort: UsageSort, order: UsageOrder): UsageFilters {
  return { ...filters, sort, order, page: 1 };
}

/** 取消表头排序时回到默认排序（请求次数从高到低）。 */
export function resetSort(filters: UsageFilters): UsageFilters {
  return withSort(filters, "requestCount", "desc");
}

export interface TrendPoint {
  key: string;
  requestCount: number;
  totalTokens: number;
}

/** 补齐范围内没有用量的日期，保证图表横轴是连续的日历日。 */
export function fillTrend(
  trend: readonly TrendPoint[],
  fromMs: number,
  toMs: number,
): TrendPoint[] {
  const byDay = new Map(trend.map((point) => [point.key, point]));
  const filled: TrendPoint[] = [];
  for (let at = fromMs; at < toMs; at += DAY_MS) {
    const key = beijingDate(at);
    filled.push(byDay.get(key) ?? { key, requestCount: 0, totalTokens: 0 });
  }
  return filled;
}
