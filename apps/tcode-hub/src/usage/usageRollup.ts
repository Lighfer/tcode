import type { SQLInputValue, StatementSync } from "node:sqlite";
import type { HubUsageEvent } from "@tcode/shared";
import type { HubDatabase } from "../store/database.js";

const BEIJING_OFFSET_MS = 8 * 3_600_000;

/** 时刻（毫秒）所在的北京自然日，格式 YYYY-MM-DD；迁移回填、汇总写入与统计查询共用这一口径。 */
export function beijingDay(timestampMs: number): string {
  return new Date(timestampMs + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

/** 汇总行的六个维度；平台与版本取事件首次入库时所属终端的值，更新事件时不改变。 */
interface UsageDailyKey {
  readonly day: string;
  readonly terminalId: string;
  readonly platform: string;
  readonly appVersion: string;
  readonly providerId: string;
  readonly modelId: string;
}

/** 事件所属的汇总行。 */
export function usageDailyKey(
  event: HubUsageEvent,
  terminalId: string,
  platform: string,
  appVersion: string,
): UsageDailyKey {
  return {
    day: beijingDay(event.startedAt),
    terminalId,
    platform,
    appVersion,
    providerId: event.providerId,
    modelId: event.modelId,
  };
}

const KEY_COLUMNS = [
  "day",
  "terminal_id",
  "platform",
  "app_version",
  "provider_id",
  "model_id",
] as const;

/** 汇总表的数值列，顺序即 SQL 参数顺序；每项给出一条事件对该列的贡献（请求数恒为 1）。 */
const METRIC_COLUMNS: ReadonlyArray<readonly [string, (event: HubUsageEvent) => number]> = [
  ["request_count", () => 1],
  ["success_count", (event) => (event.status === "completed" ? 1 : 0)],
  ["error_count", (event) => (event.status === "error" ? 1 : 0)],
  ["cancelled_count", (event) => (event.status === "cancelled" ? 1 : 0)],
  ["input_tokens", (event) => event.inputTokens],
  ["output_tokens", (event) => event.outputTokens],
  ["reasoning_tokens", (event) => event.reasoningTokens],
  ["cache_read_tokens", (event) => event.cacheReadTokens],
  ["cache_write_tokens", (event) => event.cacheWriteTokens],
  ["total_tokens", (event) => event.totalTokens],
  ["duration_ms", (event) => event.durationMs],
  ["retry_count", (event) => event.retryCount],
  // 首 Token 耗时可为空：只统计有值的条数与合计，平均值才与「只对有值的记录取平均」一致。
  ["ttft_count", (event) => (event.timeToFirstTokenMs === null ? 0 : 1)],
  ["ttft_sum", (event) => event.timeToFirstTokenMs ?? 0],
];

const keyValues = (key: UsageDailyKey): SQLInputValue[] => [
  key.day,
  key.terminalId,
  key.platform,
  key.appVersion,
  key.providerId,
  key.modelId,
];
const metricValues = (event: HubUsageEvent): number[] =>
  METRIC_COLUMNS.map(([, contribution]) => contribution(event));

const KEY_PREDICATE = KEY_COLUMNS.map((column) => `${column} = ?`).join(" AND ");
const ADD_SQL = `INSERT INTO usage_daily (${KEY_COLUMNS.join(", ")}, ${METRIC_COLUMNS.map(([column]) => column).join(", ")})
  VALUES (${Array.from({ length: KEY_COLUMNS.length + METRIC_COLUMNS.length }, () => "?").join(", ")})
  ON CONFLICT (${KEY_COLUMNS.join(", ")}) DO UPDATE SET
  ${METRIC_COLUMNS.map(([column]) => `${column} = ${column} + excluded.${column}`).join(", ")}`;
const SUBTRACT_SQL = `UPDATE usage_daily SET ${METRIC_COLUMNS.map(([column]) => `${column} = ${column} - ?`).join(", ")}
  WHERE ${KEY_PREDICATE}`;
const REMOVE_EMPTY_SQL = `DELETE FROM usage_daily WHERE ${KEY_PREDICATE} AND request_count = 0`;

/**
 * 按北京自然日汇总的用量表 usage_daily 的写入端：唯一负责汇总行的累加、扣减与清空。
 * 不开启事务，调用方必须把它与明细表的写入放在同一个事务里，汇总才始终等于明细的逐条累计。
 * 单线程同步使用，语句在构造时预编译。
 */
export class UsageRollup {
  private readonly addStatement: StatementSync;
  private readonly subtractStatement: StatementSync;
  private readonly removeEmptyStatement: StatementSync;

  constructor(db: HubDatabase) {
    this.addStatement = db.prepare(ADD_SQL);
    this.subtractStatement = db.prepare(SUBTRACT_SQL);
    this.removeEmptyStatement = db.prepare(REMOVE_EMPTY_SQL);
  }

  /** 把一条事件的贡献累加到所属汇总行，行不存在则新建。 */
  add(key: UsageDailyKey, event: HubUsageEvent): void {
    this.addStatement.run(...keyValues(key), ...metricValues(event));
  }

  /**
   * 从所属汇总行扣掉一条事件（明细里的旧值）的贡献。行不存在说明汇总与明细已不一致，
   * 此时抛出带终端、事件与汇总键的错误，不静默补写，由调用方回滚整个事务。
   */
  subtract(key: UsageDailyKey, event: HubUsageEvent): void {
    const { changes } = this.subtractStatement.run(...metricValues(event), ...keyValues(key));
    if (Number(changes) !== 1) {
      throw new Error(
        `用量汇总缺少与明细对应的行（命中 ${changes} 行，期望 1 行）：终端 ${key.terminalId}，事件 ${event.eventId}，` +
          `日期 ${key.day}，平台 ${key.platform}，版本 ${key.appVersion}，供应商 ${key.providerId}，模型 ${key.modelId}`,
      );
    }
  }

  /** 删除请求数已归零的汇总行，统计里不保留请求数为零的分组；行不存在或仍有请求时不做任何事。 */
  removeIfEmpty(key: UsageDailyKey): void {
    this.removeEmptyStatement.run(...keyValues(key));
  }
}
