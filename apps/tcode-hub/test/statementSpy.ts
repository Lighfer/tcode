import type { SQLInputValue } from "node:sqlite";
import type { HubDatabase } from "../src/store/database.js";

export interface RecordedStatement {
  readonly sql: string;
  readonly params: readonly SQLInputValue[];
}

/**
 * 代理数据库：调用照常转发到真实连接，同时记录经 `get` / `all` 执行的语句与参数，
 * 供测试用 `EXPLAIN QUERY PLAN` 检查被测代码真实执行的查询，而不是测试自己拼的 SQL。
 */
export function spyOnStatements(db: HubDatabase): {
  readonly db: HubDatabase;
  readonly statements: RecordedStatement[];
} {
  const statements: RecordedStatement[] = [];
  const spy = new Proxy(db, {
    get(target, property) {
      const member = Reflect.get(target, property, target) as unknown;
      if (property !== "prepare") {
        return typeof member === "function" ? member.bind(target) : member;
      }
      return (sql: string) => {
        const statement = target.prepare(sql);
        return new Proxy(statement, {
          get(inner, name) {
            const value = Reflect.get(inner, name, inner) as unknown;
            if (typeof value !== "function") return value;
            if (name === "get" || name === "all") {
              return (...params: SQLInputValue[]) => {
                statements.push({ sql, params });
                return value.apply(inner, params);
              };
            }
            return value.bind(inner);
          },
        });
      };
    },
  });
  return { db: spy, statements };
}

export interface RecordedRun {
  readonly sql: string;
  readonly params: readonly SQLInputValue[];
  /** 语句执行后受影响的行数。 */
  readonly changes: number;
}

export interface RunHooks {
  /** 语句执行前调用；抛出的错误会作为该语句的失败，用来注入中途故障。 */
  beforeRun?(sql: string, params: readonly SQLInputValue[]): void;
  /** 语句执行后调用，用来在两次写入之间模拟其他写入者。 */
  afterRun?(run: RecordedRun): void;
}

/**
 * 代理数据库：记录经 `run` 执行的写语句（含受影响行数），并允许在执行前后挂钩。
 * 用来检查被测代码真实的写入批次与顺序，而不是测试自己拼的 SQL。
 */
export function spyOnRuns(
  db: HubDatabase,
  hooks: RunHooks = {},
): { readonly db: HubDatabase; readonly runs: RecordedRun[] } {
  const runs: RecordedRun[] = [];
  const spy = new Proxy(db, {
    get(target, property) {
      const member = Reflect.get(target, property, target) as unknown;
      if (property !== "prepare") {
        return typeof member === "function" ? member.bind(target) : member;
      }
      return (sql: string) => {
        const statement = target.prepare(sql);
        return new Proxy(statement, {
          get(inner, name) {
            const value = Reflect.get(inner, name, inner) as unknown;
            if (typeof value !== "function") return value;
            if (name !== "run") return value.bind(inner);
            return (...params: SQLInputValue[]) => {
              hooks.beforeRun?.(sql, params);
              const result = value.apply(inner, params) as { changes: number | bigint };
              const run: RecordedRun = { sql, params, changes: Number(result.changes) };
              runs.push(run);
              hooks.afterRun?.(run);
              return result;
            };
          },
        });
      };
    },
  });
  return { db: spy, runs };
}

/** 取出某条已记录语句的查询计划明细行。 */
export function queryPlanLines(db: HubDatabase, statement: RecordedStatement): string[] {
  const rows = db
    .prepare(`EXPLAIN QUERY PLAN ${statement.sql}`)
    .all(...statement.params) as unknown as { detail: string }[];
  return rows.map((row) => row.detail);
}
