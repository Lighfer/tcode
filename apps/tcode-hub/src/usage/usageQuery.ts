import type { SQLInputValue } from "node:sqlite";
import type { HubDatabase } from "../store/database.js";
import type { UsageGroup, UsageQuery } from "./usageInput.js";
import { beijingDay } from "./usageRollup.js";

export interface UsageMetrics {
  requestCount: number;
  successCount: number;
  errorCount: number;
  cancelledCount: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  durationMs: number;
  averageDurationMs: number;
  averageTtftMs: number | null;
  errorRate: number;
  retryCount: number;
}

export interface UsageGroupRow extends UsageMetrics {
  key: string;
}

/*
 * 查询约束（依据与耗时预算见 hub.spec.md「性能与资源预算」）：
 * - 汇总、分组与趋势只读按北京自然日汇总的 usage_daily，不读取明细表 client_usage，也不连接 terminals；
 * - 日期范围是主键（day 开头）上的范围扫描；
 * - 供应商、模型、平台、版本筛选写成一元加号形式（+column = ?）：库里没有 ANALYZE 统计，
 *   规划器认为「等值筛选只命中约 10 行」，会改走这些列的索引并放弃日期范围，
 *   遇到命中大半张表的筛选就比按日期范围扫描慢，带供应商筛选的短范围查询还会读完该供应商的全部历史；
 *   一元加号使该条件不能用于选索引。终端筛选保留索引：一个终端的汇总行远少于范围内的全部行。
 */

/** 汇总表数值列的合计与由它们算出的平均值、失败率；口径与逐条累计相同。 */
const METRICS_SQL = [
  "COALESCE(SUM(request_count), 0) AS requestCount",
  "COALESCE(SUM(success_count), 0) AS successCount",
  "COALESCE(SUM(error_count), 0) AS errorCount",
  "COALESCE(SUM(cancelled_count), 0) AS cancelledCount",
  "COALESCE(SUM(input_tokens), 0) AS inputTokens",
  "COALESCE(SUM(output_tokens), 0) AS outputTokens",
  "COALESCE(SUM(reasoning_tokens), 0) AS reasoningTokens",
  "COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens",
  "COALESCE(SUM(cache_write_tokens), 0) AS cacheWriteTokens",
  "COALESCE(SUM(total_tokens), 0) AS totalTokens",
  "COALESCE(SUM(duration_ms), 0) AS durationMs",
  "COALESCE(SUM(retry_count), 0) AS retryCount",
  "CASE WHEN SUM(request_count) > 0 THEN SUM(duration_ms) * 1.0 / SUM(request_count) ELSE 0 END AS averageDurationMs",
  // 首 Token 平均只对有值的记录取平均；范围内没有任何有值记录时为空。
  "CASE WHEN SUM(ttft_count) > 0 THEN SUM(ttft_sum) * 1.0 / SUM(ttft_count) END AS averageTtftMs",
  "CASE WHEN SUM(request_count) > 0 THEN SUM(error_count) * 1.0 / SUM(request_count) ELSE 0 END AS errorRate",
].join(", ");

/** 各分组维度的分组键表达式。 */
const GROUP_KEY: Readonly<Record<UsageGroup, string>> = {
  day: "day",
  terminal: "terminal_id",
  model: "provider_id || ' / ' || model_id",
  provider: "provider_id",
  platform: "platform",
  version: "app_version",
};

/**
 * 日期范围与筛选条件，筛选值一律走绑定参数。`from`、`to` 由 parseUsageQuery 保证对齐到北京自然日零点
 * （范围起点含、终点不含），转换成汇总表的日期闭区间：起点所在日到终点前一毫秒所在日。
 */
function buildWhere(query: UsageQuery): { sql: string; values: SQLInputValue[] } {
  const clauses = ["day >= ?", "day <= ?"];
  const values: SQLInputValue[] = [beijingDay(query.from), beijingDay(query.to - 1)];
  if (query.terminalId !== undefined) {
    clauses.push("terminal_id = ?");
    values.push(query.terminalId);
  }
  const unindexedFilters: ReadonlyArray<readonly [string | undefined, string]> = [
    [query.modelId, "model_id"],
    [query.providerId, "provider_id"],
    [query.platform, "platform"],
    [query.appVersion, "app_version"],
  ];
  for (const [value, column] of unindexedFilters) {
    if (value === undefined) continue;
    clauses.push(`+${column} = ?`);
    values.push(value);
  }
  return { sql: clauses.join(" AND "), values };
}

function groupedSql(group: UsageGroup, where: string, orderBy: string): string {
  const key = GROUP_KEY[group];
  return `SELECT ${key} AS key, ${METRICS_SQL} FROM usage_daily WHERE ${where} GROUP BY ${key} ORDER BY ${orderBy}`;
}

/*
 * 筛选清单用松散索引扫描：每次直接跳到下一个不同取值，耗时只与不同取值的个数有关，与行数无关。
 * 供应商与模型分两级跳跃，避免把两个字符串拼成一个键再拆开。
 */
const MODELS_SQL = `WITH RECURSIVE
  p(provider) AS (
    SELECT min(provider_id) FROM usage_daily
    UNION ALL
    SELECT (SELECT min(provider_id) FROM usage_daily WHERE provider_id > p.provider)
    FROM p WHERE p.provider IS NOT NULL
  ),
  pm(provider, model) AS (
    SELECT p.provider, (SELECT min(model_id) FROM usage_daily WHERE provider_id = p.provider)
    FROM p WHERE p.provider IS NOT NULL
    UNION ALL
    SELECT pm.provider, (SELECT min(model_id) FROM usage_daily
                         WHERE provider_id = pm.provider AND model_id > pm.model)
    FROM pm WHERE pm.model IS NOT NULL
  )
  SELECT provider AS providerId, model AS modelId FROM pm WHERE model IS NOT NULL
  ORDER BY provider, model`;

const VERSIONS_SQL = `WITH RECURSIVE v(version) AS (
    SELECT min(app_version) FROM usage_daily
    UNION ALL
    SELECT (SELECT min(app_version) FROM usage_daily WHERE app_version > v.version)
    FROM v WHERE v.version IS NOT NULL
  )
  SELECT version FROM v WHERE version IS NOT NULL ORDER BY version`;

export function queryUsage(db: HubDatabase, query: UsageQuery) {
  const where = buildWhere(query);
  const summary = db
    .prepare(`SELECT ${METRICS_SQL} FROM usage_daily WHERE ${where.sql}`)
    .get(...where.values) as unknown as UsageMetrics;

  // 一次取回全部分组再在内存分页：分组数受维度取值个数限制，换来不必再单独计数。
  const orderBy = `${query.sort} ${query.order.toUpperCase()}, key ASC`;
  const groups = db
    .prepare(groupedSql(query.groupBy, where.sql, orderBy))
    .all(...where.values) as unknown as UsageGroupRow[];
  const offset = (query.page - 1) * query.pageSize;

  const trend = db
    .prepare(groupedSql("day", where.sql, "key"))
    .all(...where.values) as unknown as UsageGroupRow[];
  const models = db.prepare(MODELS_SQL).all() as unknown as {
    providerId: string;
    modelId: string;
  }[];
  const versions = (db.prepare(VERSIONS_SQL).all() as { version: string }[]).map(
    (row) => row.version,
  );
  return {
    summary,
    rows: groups.slice(offset, offset + query.pageSize),
    trend,
    models,
    versions,
    total: groups.length,
    page: query.page,
    pageSize: query.pageSize,
    from: query.from,
    to: query.to,
    groupBy: query.groupBy,
  };
}
