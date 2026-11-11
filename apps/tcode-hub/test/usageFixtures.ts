import type { HubUsageEvent } from "@tcode/shared";
import type { HubDatabase } from "../src/store/database.js";
import type { TerminalSyncInput } from "../src/store/terminals.js";
import type { UsageGroup, UsageQuery } from "../src/usage/usageInput.js";
import type { UsageGroupRow, UsageMetrics } from "../src/usage/usageQuery.js";

/** 北京时间（UTC+8）的时刻，测试数据按北京自然日分组。 */
export function beijingTime(text: string): number {
  return Date.parse(`${text}+08:00`);
}

/** 构造一条通过 `hubUsageEventSchema` 校验的用量事件，字段可按需覆盖。 */
export function usageEvent(n: number, overrides: Partial<HubUsageEvent> = {}): HubUsageEvent {
  return {
    eventId: `event-${n}`,
    revision: 1,
    providerId: "hub:alpha",
    modelId: "model-a",
    status: "completed",
    startedAt: beijingTime("2024-03-01T10:00:00"),
    durationMs: 1000,
    timeToFirstTokenMs: 200,
    inputTokens: 100,
    outputTokens: 50,
    reasoningTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 150,
    retryCount: 0,
    ...overrides,
  };
}

/** 一条已入库的用量：事件本身，加上入库时所属终端的平台与版本。 */
export interface StoredUsage {
  readonly terminal: TerminalSyncInput;
  readonly event: HubUsageEvent;
}

/** 统计查询的构造器：日期按北京自然日闭区间给出，其余取默认并可覆盖。 */
export function usageQuery(
  range: { from: string; to: string },
  overrides: Partial<UsageQuery> = {},
): UsageQuery {
  const from = beijingTime(`${range.from}T00:00:00`);
  const to = beijingTime(`${range.to}T00:00:00`) + 86_400_000;
  return {
    from,
    to,
    groupBy: "terminal",
    sort: "requestCount",
    order: "desc",
    page: 1,
    pageSize: 25,
    ...overrides,
  };
}

const beijingDay = (startedAt: number): string =>
  new Date(startedAt + 8 * 3_600_000).toISOString().slice(0, 10);

const GROUP_KEY: Record<UsageGroup, (row: StoredUsage) => string> = {
  day: (row) => beijingDay(row.event.startedAt),
  terminal: (row) => row.terminal.id,
  model: (row) => `${row.event.providerId} / ${row.event.modelId}`,
  provider: (row) => row.event.providerId,
  platform: (row) => row.terminal.platform,
  version: (row) => row.terminal.appVersion,
};

/** 独立于 SQL 的期望值：直接用原始事件逐项累计，作为统计口径的参照。 */
export function expectedMetrics(rows: readonly StoredUsage[]): UsageMetrics {
  const count = rows.length;
  const sum = (pick: (event: HubUsageEvent) => number): number =>
    rows.reduce((total, row) => total + pick(row.event), 0);
  const countStatus = (status: HubUsageEvent["status"]): number =>
    rows.filter((row) => row.event.status === status).length;
  const firstTokenValues = rows.flatMap((row) =>
    row.event.timeToFirstTokenMs === null ? [] : [row.event.timeToFirstTokenMs],
  );
  const durationMs = sum((event) => event.durationMs);
  return {
    requestCount: count,
    successCount: countStatus("completed"),
    errorCount: countStatus("error"),
    cancelledCount: countStatus("cancelled"),
    inputTokens: sum((event) => event.inputTokens),
    outputTokens: sum((event) => event.outputTokens),
    reasoningTokens: sum((event) => event.reasoningTokens),
    cacheReadTokens: sum((event) => event.cacheReadTokens),
    cacheWriteTokens: sum((event) => event.cacheWriteTokens),
    totalTokens: sum((event) => event.totalTokens),
    durationMs,
    averageDurationMs: count === 0 ? 0 : durationMs / count,
    averageTtftMs: firstTokenValues.length
      ? firstTokenValues.reduce((total, value) => total + value, 0) / firstTokenValues.length
      : null,
    errorRate: count === 0 ? 0 : countStatus("error") / count,
    retryCount: sum((event) => event.retryCount),
  };
}

/** 参照实现：按维度分组，并按「所选指标、分组键升序」排序（二进制比较，与 SQLite 默认一致）。 */
export function expectedGroups(
  rows: readonly StoredUsage[],
  groupBy: UsageGroup,
  sort: keyof UsageMetrics = "requestCount",
  order: "asc" | "desc" = "desc",
): UsageGroupRow[] {
  const buckets = new Map<string, StoredUsage[]>();
  for (const row of rows) {
    const key = GROUP_KEY[groupBy](row);
    buckets.set(key, [...(buckets.get(key) ?? []), row]);
  }
  const groups = [...buckets].map(([key, members]) => ({ key, ...expectedMetrics(members) }));
  const direction = order === "asc" ? 1 : -1;
  return groups.sort((left, right) => {
    const leftValue = left[sort] as number;
    const rightValue = right[sort] as number;
    if (leftValue !== rightValue) return (leftValue - rightValue) * direction;
    return left.key < right.key ? -1 : left.key > right.key ? 1 : 0;
  });
}

/** 按日汇总表 usage_daily 一行的内容，列名与表一致。 */
export interface DailyRollupRow {
  day: string;
  terminal_id: string;
  platform: string;
  app_version: string;
  provider_id: string;
  model_id: string;
  request_count: number;
  success_count: number;
  error_count: number;
  cancelled_count: number;
  input_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  total_tokens: number;
  duration_ms: number;
  retry_count: number;
  ttft_count: number;
  ttft_sum: number;
}

const ROLLUP_KEY_COLUMNS = [
  "day",
  "terminal_id",
  "platform",
  "app_version",
  "provider_id",
  "model_id",
] as const;

/**
 * 参照实现：直接用原始事件按「日期、终端、平台、版本、供应商、模型」逐条累计，按主键排序。
 * 与被测的汇总写入和迁移回填互相独立，作为 usage_daily 内容的期望值。
 */
export function expectedDailyRollup(rows: readonly StoredUsage[]): DailyRollupRow[] {
  const buckets = new Map<string, DailyRollupRow>();
  for (const { terminal, event } of rows) {
    const key = {
      day: beijingDay(event.startedAt),
      terminal_id: terminal.id,
      platform: terminal.platform,
      app_version: terminal.appVersion,
      provider_id: event.providerId,
      model_id: event.modelId,
    };
    const id = JSON.stringify(Object.values(key));
    const row = buckets.get(id) ?? {
      ...key,
      request_count: 0,
      success_count: 0,
      error_count: 0,
      cancelled_count: 0,
      input_tokens: 0,
      output_tokens: 0,
      reasoning_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      total_tokens: 0,
      duration_ms: 0,
      retry_count: 0,
      ttft_count: 0,
      ttft_sum: 0,
    };
    row.request_count += 1;
    row.success_count += event.status === "completed" ? 1 : 0;
    row.error_count += event.status === "error" ? 1 : 0;
    row.cancelled_count += event.status === "cancelled" ? 1 : 0;
    row.input_tokens += event.inputTokens;
    row.output_tokens += event.outputTokens;
    row.reasoning_tokens += event.reasoningTokens;
    row.cache_read_tokens += event.cacheReadTokens;
    row.cache_write_tokens += event.cacheWriteTokens;
    row.total_tokens += event.totalTokens;
    row.duration_ms += event.durationMs;
    row.retry_count += event.retryCount;
    row.ttft_count += event.timeToFirstTokenMs === null ? 0 : 1;
    row.ttft_sum += event.timeToFirstTokenMs ?? 0;
    buckets.set(id, row);
  }
  return [...buckets.values()].sort((left, right) => {
    for (const column of ROLLUP_KEY_COLUMNS) {
      if (left[column] !== right[column]) return left[column] < right[column] ? -1 : 1;
    }
    return 0;
  });
}

/** 读出汇总表全部行（按主键排序），转成普通对象以便与期望值做严格深度比较。 */
export function readDailyRollup(db: HubDatabase): DailyRollupRow[] {
  const order = ROLLUP_KEY_COLUMNS.join(", ");
  return structuredClone(
    db.prepare(`SELECT * FROM usage_daily ORDER BY ${order}`).all() as unknown as DailyRollupRow[],
  );
}

/** 参照实现：落在 [from, to) 内，并满足全部筛选条件的行。 */
export function expectedRows(rows: readonly StoredUsage[], query: UsageQuery): StoredUsage[] {
  return rows.filter(({ terminal, event }) => {
    if (event.startedAt < query.from || event.startedAt >= query.to) return false;
    if (query.terminalId !== undefined && terminal.id !== query.terminalId) return false;
    if (query.modelId !== undefined && event.modelId !== query.modelId) return false;
    if (query.providerId !== undefined && event.providerId !== query.providerId) return false;
    if (query.platform !== undefined && terminal.platform !== query.platform) return false;
    if (query.appVersion !== undefined && terminal.appVersion !== query.appVersion) return false;
    return true;
  });
}
