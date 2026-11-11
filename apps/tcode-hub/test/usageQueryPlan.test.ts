import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { USAGE_GROUPS, type UsageQuery } from "../src/usage/usageInput.js";
import { queryUsage } from "../src/usage/usageQuery.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { queryPlanLines, spyOnStatements } from "./statementSpy.js";
import { USAGE_TERMINALS, buildUsageDataset, ingestUsageDataset } from "./usageDataset.js";
import { usageQuery } from "./usageFixtures.js";

const RANGE = { from: "2024-03-01", to: "2024-03-05" };

const ALL_FILTERS: Partial<UsageQuery> = {
  terminalId: USAGE_TERMINALS[0]!.id,
  platform: "win32",
  appVersion: "0.0.18",
  providerId: "hub:alpha",
  modelId: "model-a",
};

/** 不含终端筛选的四个筛选条件：它们不允许改变统计语句的访问路径。 */
const NON_TERMINAL_FILTERS: ReadonlyArray<readonly [string, Partial<UsageQuery>]> = [
  ["供应商", { providerId: "hub:alpha" }],
  ["模型", { modelId: "model-a" }],
  ["平台", { platform: "win32" }],
  ["版本", { appVersion: "0.0.18" }],
  [
    "供应商、模型、平台与版本",
    { platform: "win32", appVersion: "0.0.18", providerId: "hub:alpha", modelId: "model-a" },
  ],
];

/** 访问汇总表的计划行；递归清单语句里的 CTE 临时表（p、pm、v）不算。 */
const ROLLUP_ACCESS = /^(SCAN|SEARCH) usage_daily\b/u;
const DATE_RANGE_ON_PRIMARY_KEY = /^SEARCH usage_daily USING PRIMARY KEY \(day>\? AND day<\?\)$/u;
const TERMINAL_AND_DATE_RANGE =
  /^SEARCH usage_daily USING INDEX usage_daily_terminal \(terminal_id=\? AND day>\? AND day<\?\)$/u;

interface ExecutedPlan {
  readonly sql: string;
  readonly lines: string[];
}

describe("用量统计查询计划", () => {
  let testHub: TestHub;

  before(async () => {
    testHub = await createTestHub();
    ingestUsageDataset(testHub, buildUsageDataset());
  });

  after(async () => {
    await testHub.dispose();
  });

  /** 执行统计查询，返回被测代码真实执行的每条语句及其查询计划。 */
  function executedPlans(overrides: Partial<UsageQuery>): ExecutedPlan[] {
    const spy = spyOnStatements(testHub.hub.db);
    queryUsage(spy.db, usageQuery(RANGE, overrides));
    return spy.statements.map((statement) => ({
      sql: statement.sql,
      lines: queryPlanLines(testHub.hub.db, statement),
    }));
  }

  const isListing = (plan: ExecutedPlan): boolean => /WITH RECURSIVE/u.test(plan.sql);

  for (const groupBy of USAGE_GROUPS) {
    for (const filtered of [false, true]) {
      it(`按${groupBy}分组${filtered ? "并带全部筛选" : ""}：统计语句只在汇总表上按日期或终端范围读取`, () => {
        const plans = executedPlans({ groupBy, ...(filtered ? ALL_FILTERS : {}) });
        const stats = plans.filter((plan) => !isListing(plan));
        assert.equal(stats.length, 3, "汇总、分组与趋势三条统计语句");
        assert.equal(plans.length - stats.length, 2, "模型与版本两条清单语句");

        for (const plan of stats) {
          const access = plan.lines.filter((line) => ROLLUP_ACCESS.test(line));
          assert.equal(access.length, 1, `每条统计语句只读一次汇总表：\n${plan.lines.join("\n")}`);
          assert.match(
            access[0]!,
            filtered ? TERMINAL_AND_DATE_RANGE : DATE_RANGE_ON_PRIMARY_KEY,
            plan.sql,
          );
        }

        const everyLine = plans.flatMap((plan) => plan.lines);
        assert.ok(
          everyLine.every((line) => !/\bclient_usage\b/u.test(line)),
          "统计不读取用量明细表",
        );
        assert.ok(
          everyLine.every((line) => !/\bterminals\b/u.test(line)),
          "统计不连接终端表",
        );
      });
    }
  }

  for (const [label, filter] of NON_TERMINAL_FILTERS) {
    it(`${label}筛选不改变访问路径：仍按日期范围读取主键`, () => {
      const plans = executedPlans({ groupBy: "model", ...filter });
      const stats = plans.filter((plan) => !isListing(plan));
      assert.equal(stats.length, 3);
      for (const plan of stats) {
        const access = plan.lines.filter((line) => ROLLUP_ACCESS.test(line));
        assert.equal(access.length, 1, plan.lines.join("\n"));
        assert.match(access[0]!, DATE_RANGE_ON_PRIMARY_KEY, plan.sql);
      }
    });
  }

  it("模型与版本清单只走覆盖索引的松散扫描", () => {
    const listings = executedPlans({ groupBy: "terminal" }).filter(isListing);
    assert.equal(listings.length, 2);
    const used = new Set<string>();
    for (const plan of listings) {
      const access = plan.lines.filter((line) => ROLLUP_ACCESS.test(line));
      assert.ok(access.length >= 1, plan.lines.join("\n"));
      for (const line of access) {
        assert.match(line, /^SEARCH usage_daily USING COVERING INDEX usage_daily_\w+/u, line);
        used.add(/INDEX (usage_daily_\w+)/u.exec(line)![1]!);
      }
    }
    assert.deepEqual([...used].sort(), ["usage_daily_provider_model", "usage_daily_version"]);
  });

  it("分组语句一次取回全部分组，不再单独执行计数语句", () => {
    const spy = spyOnStatements(testHub.hub.db);
    queryUsage(spy.db, usageQuery(RANGE, { groupBy: "terminal", pageSize: 2 }));
    assert.ok(
      spy.statements.every(
        (statement) => !/SELECT COUNT\(\*\) AS count FROM \(/u.test(statement.sql),
      ),
      "不应再有对分组结果计数的子查询",
    );
    assert.ok(
      spy.statements.every((statement) => !/\bLIMIT\b/u.test(statement.sql)),
      "分组语句不带分页 LIMIT，由内存分页",
    );
  });
});
