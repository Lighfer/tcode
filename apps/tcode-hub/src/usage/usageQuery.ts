import type { SQLInputValue } from "node:sqlite";
import type { HubDatabase } from "../store/database.js";
import type { UsageGroup, UsageQuery } from "./usageInput.js";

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
const json = (key: string) => `json_extract(u.payload, '$.${key}')`;
const GROUP_SQL: Record<UsageGroup, string> = {
  day: "strftime('%Y-%m-%d', u.started_at / 1000, 'unixepoch', '+8 hours')",
  terminal: "u.terminal_id",
  model: `${json("providerId")} || ' / ' || ${json("modelId")}`,
  provider: json("providerId"),
  platform: "u.platform",
  version: "u.app_version",
};
const sums = [
  "inputTokens",
  "outputTokens",
  "reasoningTokens",
  "cacheReadTokens",
  "cacheWriteTokens",
  "totalTokens",
  "durationMs",
  "retryCount",
];
const METRICS_SQL = [
  "COUNT(*) AS requestCount",
  ...["completed", "error", "cancelled"].map(
    (status, index) =>
      `COALESCE(SUM(${json("status")} = '${status}'), 0) AS ${["successCount", "errorCount", "cancelledCount"][index]}`,
  ),
  ...sums.map((key) => `COALESCE(SUM(${json(key)}), 0) AS ${key}`),
  `COALESCE(AVG(${json("durationMs")}), 0) AS averageDurationMs`,
  `AVG(${json("timeToFirstTokenMs")}) AS averageTtftMs`,
  `COALESCE(AVG(${json("status")} = 'error'), 0) AS errorRate`,
].join(", ");

export function queryUsage(db: HubDatabase, query: UsageQuery) {
  const where = ["u.started_at >= ?", "u.started_at < ?"];
  const values: SQLInputValue[] = [query.from, query.to];
  for (const [key, sql] of Object.entries({
    terminalId: "u.terminal_id",
    modelId: json("modelId"),
    providerId: json("providerId"),
    platform: "u.platform",
    appVersion: "u.app_version",
  })) {
    const value = query[key as keyof UsageQuery];
    if (typeof value === "string") {
      where.push(`${sql} = ?`);
      values.push(value);
    }
  }
  const source = `FROM client_usage u JOIN terminals t ON t.id = u.terminal_id WHERE ${where.join(" AND ")}`;
  const group = GROUP_SQL[query.groupBy];
  const summary = db
    .prepare(`SELECT ${METRICS_SQL} ${source}`)
    .get(...values) as unknown as UsageMetrics;
  const count = db
    .prepare(`SELECT COUNT(*) AS count FROM (SELECT 1 ${source} GROUP BY ${group})`)
    .get(...values) as { count: number };
  const rows = db
    .prepare(`SELECT ${group} AS key, ${METRICS_SQL} ${source} GROUP BY ${group}
    ORDER BY ${query.sort} ${query.order.toUpperCase()}, key ASC LIMIT ? OFFSET ?`)
    .all(
      ...values,
      query.pageSize,
      (query.page - 1) * query.pageSize,
    ) as unknown as UsageGroupRow[];
  const trend = db
    .prepare(
      `SELECT ${GROUP_SQL.day} AS key, ${METRICS_SQL} ${source} GROUP BY ${GROUP_SQL.day} ORDER BY key`,
    )
    .all(...values) as unknown as UsageGroupRow[];
  const models = db
    .prepare(
      `SELECT DISTINCT ${json("providerId")} AS providerId, ${json("modelId")} AS modelId FROM client_usage u ORDER BY providerId, modelId`,
    )
    .all() as unknown as { providerId: string; modelId: string }[];
  const versions = (
    db.prepare("SELECT DISTINCT app_version FROM client_usage ORDER BY app_version").all() as {
      app_version: string;
    }[]
  ).map((row) => row.app_version);
  return {
    summary,
    rows,
    trend,
    models,
    versions,
    total: count.count,
    page: query.page,
    pageSize: query.pageSize,
    from: query.from,
    to: query.to,
    groupBy: query.groupBy,
  };
}
