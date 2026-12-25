import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { TerminalStore, USAGE_DELETE_BATCH_ROWS } from "../src/store/terminals.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { queryPlanLines, spyOnRuns, type RecordedRun } from "./statementSpy.js";
import { terminalFixture } from "./terminalFixtures.js";
import { beijingTime, usageEvent } from "./usageFixtures.js";

const LONG_AGO = Date.now() - 10 * 86_400_000;

describe("终端删除：用量明细分批删除", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  /** 登记一台离线终端并直接写入指定数量的用量明细，绕过 ingest 以便快速构造大终端。 */
  function seedTerminal(index: number, rows: number): string {
    const terminal = terminalFixture(index);
    testHub.hub.terminals.sync(terminal, null, LONG_AGO);
    const insert = testHub.hub.db.prepare(
      `INSERT INTO client_usage (terminal_id, event_id, revision, started_at, payload, platform, app_version)
       VALUES (?, ?, 1, ?, ?, ?, ?)`,
    );
    testHub.hub.db.exec("BEGIN");
    for (let serial = 0; serial < rows; serial += 1) {
      const event = usageEvent(serial);
      insert.run(
        terminal.id,
        event.eventId,
        beijingTime("2024-03-01T10:00:00") + serial,
        JSON.stringify(event),
        terminal.platform,
        terminal.appVersion,
      );
    }
    testHub.hub.db.exec("COMMIT");
    return terminal.id;
  }

  /** 直接写入指定数量的按日汇总行（每行一个不同日期），用来构造汇总行很多的重度终端。 */
  function seedRollup(terminalId: string, rows: number): void {
    const insert = testHub.hub.db.prepare(
      `INSERT INTO usage_daily (
         day, terminal_id, platform, app_version, provider_id, model_id,
         request_count, success_count, error_count, cancelled_count,
         input_tokens, output_tokens, reasoning_tokens, cache_read_tokens, cache_write_tokens,
         total_tokens, duration_ms, retry_count, ttft_count, ttft_sum
       ) VALUES (?, ?, 'win32', '0.0.18', 'provider-a', 'model-a', 1, 1, 0, 0, 10, 5, 0, 0, 0, 15, 100, 0, 1, 50)`,
    );
    testHub.hub.db.exec("BEGIN");
    for (let index = 0; index < rows; index += 1) {
      const day = new Date(Date.UTC(2000, 0, 1) + index * 86_400_000).toISOString().slice(0, 10);
      insert.run(day, terminalId);
    }
    testHub.hub.db.exec("COMMIT");
  }

  const count = (sql: string, ...params: string[]): number =>
    (testHub.hub.db.prepare(sql).get(...params) as { n: number }).n;

  const isUsageBatch = (run: RecordedRun): boolean =>
    run.sql.includes("DELETE FROM client_usage") && run.sql.includes("LIMIT");

  const isRollupBatch = (run: RecordedRun): boolean =>
    run.sql.includes("DELETE FROM usage_daily") && run.sql.includes("LIMIT");

  it("每批最多删除一个批次上限的行数，终端行在明细删完之后才删除", async () => {
    const id = seedTerminal(1, USAGE_DELETE_BATCH_ROWS * 2 + 300);
    const spy = spyOnRuns(testHub.hub.db);
    const store = new TerminalStore(spy.db);

    const summary = await store.removeByIds([id], false);

    assert.deepEqual(
      { ...summary },
      { terminals: 1, usageRecords: USAGE_DELETE_BATCH_ROWS * 2 + 300, deliveries: 0 },
    );
    assert.deepEqual(
      spy.runs.filter(isUsageBatch).map((run) => run.changes),
      [USAGE_DELETE_BATCH_ROWS, USAGE_DELETE_BATCH_ROWS, 300],
    );
    const lastBatch = spy.runs.findLastIndex(isUsageBatch);
    const terminalDelete = spy.runs.findIndex((run) => run.sql.includes("DELETE FROM terminals"));
    assert.ok(terminalDelete > lastBatch, "终端行必须在最后一批明细之后删除");
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM terminals"), 0);
  });

  it("批与批之间让出事件循环，其他回调能在清理期间执行", async () => {
    const id = seedTerminal(2, USAGE_DELETE_BATCH_ROWS * 3);
    let ticks = 0;
    let running = true;
    // 每轮事件循环迭代恰好执行一次；清理若是一次同步完成，这里的计数几乎为 0。
    const probe = (async () => {
      while (running) {
        await new Promise<void>((resolveTick) => setImmediate(resolveTick));
        ticks += 1;
      }
    })();

    await testHub.hub.terminals.removeByIds([id], false);
    running = false;
    await probe;

    assert.ok(ticks >= 3, `三批明细之间至少应让出三轮事件循环，实际 ${ticks} 轮`);
  });

  it("中途失败时保留终端且没有孤儿明细，重新执行同一删除可以继续完成", async () => {
    const id = seedTerminal(3, USAGE_DELETE_BATCH_ROWS * 2 + 300);
    let batches = 0;
    const failing = spyOnRuns(testHub.hub.db, {
      beforeRun(sql) {
        if (sql.includes("DELETE FROM client_usage") && sql.includes("LIMIT")) {
          batches += 1;
          if (batches === 2) throw new Error("注入故障：第二批删除失败");
        }
      },
    });

    await assert.rejects(() => new TerminalStore(failing.db).removeByIds([id], false), {
      message: "注入故障：第二批删除失败",
    });

    assert.equal(count("SELECT COUNT(*) AS n FROM terminals"), 1, "终端行必须保留");
    assert.equal(
      count("SELECT COUNT(*) AS n FROM client_usage"),
      USAGE_DELETE_BATCH_ROWS + 300,
      "只有第一批明细已经删除",
    );
    assert.equal(
      count(
        "SELECT COUNT(*) AS n FROM client_usage WHERE terminal_id NOT IN (SELECT id FROM terminals)",
      ),
      0,
    );
    assert.equal(testHub.hub.db.prepare("PRAGMA foreign_key_check").all().length, 0);

    const retried = await testHub.hub.terminals.removeByIds([id], false);
    assert.equal(retried.terminals, 1);
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM terminals"), 0);
  });

  it("最后一批之后新到的明细在删除终端行时一并清理，不触发外键冲突", async () => {
    const id = seedTerminal(4, USAGE_DELETE_BATCH_ROWS + 10);
    const lateInsert = testHub.hub.db.prepare(
      `INSERT INTO client_usage (terminal_id, event_id, revision, started_at, payload, platform, app_version)
       VALUES (?, 'late-event', 1, ?, '{}', 'win32', '0.0.18')`,
    );
    let injected = false;
    const spy = spyOnRuns(testHub.hub.db, {
      afterRun(run) {
        // 模拟终端在批间上传了新的用量：只在最后一批（不足一批）完成后写入一次。
        if (!injected && run.sql.includes("LIMIT") && run.changes < USAGE_DELETE_BATCH_ROWS) {
          injected = true;
          lateInsert.run(id, beijingTime("2024-03-02T10:00:00"));
        }
      },
    });

    await new TerminalStore(spy.db).removeByIds([id], false);

    assert.ok(injected, "测试必须真的注入了批间写入");
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM terminals"), 0);
  });

  it("同时发起的多次删除按顺序执行，不同终端的批次不交错", async () => {
    const first = seedTerminal(5, USAGE_DELETE_BATCH_ROWS * 2);
    const second = seedTerminal(6, USAGE_DELETE_BATCH_ROWS * 2);
    const spy = spyOnRuns(testHub.hub.db);
    const store = new TerminalStore(spy.db);

    const results = await Promise.all([
      store.removeByIds([first], false),
      store.removeByIds([second], false),
    ]);

    assert.deepEqual(
      results.map((summary) => summary.terminals),
      [1, 1],
    );
    const order = spy.runs.filter(isUsageBatch).map((run) => run.params[0]);
    assert.deepEqual(order.slice(0, 3), [first, first, first], "第一台的批次应全部先于第二台");
    assert.deepEqual(order.slice(3), [second, second, second]);
  });

  it("汇总行与明细一样分批删除，汇总批次在明细批次之后，终端行最后删除", async () => {
    const id = seedTerminal(10, USAGE_DELETE_BATCH_ROWS + 20);
    seedRollup(id, USAGE_DELETE_BATCH_ROWS * 2 + 300);
    const spy = spyOnRuns(testHub.hub.db);

    await new TerminalStore(spy.db).removeByIds([id], false);

    assert.deepEqual(
      spy.runs.filter(isUsageBatch).map((run) => run.changes),
      [USAGE_DELETE_BATCH_ROWS, 20],
    );
    assert.deepEqual(
      spy.runs.filter(isRollupBatch).map((run) => run.changes),
      [USAGE_DELETE_BATCH_ROWS, USAGE_DELETE_BATCH_ROWS, 300],
    );
    const lastDetailBatch = spy.runs.findLastIndex(isUsageBatch);
    const firstRollupBatch = spy.runs.findIndex(isRollupBatch);
    const lastRollupBatch = spy.runs.findLastIndex(isRollupBatch);
    const terminalDelete = spy.runs.findIndex((run) => run.sql.includes("DELETE FROM terminals"));
    assert.ok(firstRollupBatch > lastDetailBatch, "汇总批次必须在最后一批明细之后");
    assert.ok(terminalDelete > lastRollupBatch, "终端行必须在最后一批汇总之后删除");
    assert.equal(count("SELECT COUNT(*) AS n FROM usage_daily"), 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM terminals"), 0);
    assert.equal(testHub.hub.db.prepare("PRAGMA foreign_key_check").all().length, 0);
  });

  it("汇总行删到一半失败时保留终端，明细已经删完，重新执行同一删除可以继续完成", async () => {
    const id = seedTerminal(11, 10);
    seedRollup(id, USAGE_DELETE_BATCH_ROWS * 2 + 300);
    let batches = 0;
    const failing = spyOnRuns(testHub.hub.db, {
      beforeRun(sql) {
        if (sql.includes("DELETE FROM usage_daily") && sql.includes("LIMIT")) {
          batches += 1;
          if (batches === 2) throw new Error("注入故障：第二批汇总删除失败");
        }
      },
    });

    await assert.rejects(() => new TerminalStore(failing.db).removeByIds([id], false), {
      message: "注入故障：第二批汇总删除失败",
    });

    assert.equal(count("SELECT COUNT(*) AS n FROM terminals"), 1, "终端行必须保留");
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), 0, "明细在汇总之前已经删完");
    assert.equal(
      count("SELECT COUNT(*) AS n FROM usage_daily"),
      USAGE_DELETE_BATCH_ROWS + 300,
      "只有第一批汇总已经删除",
    );
    assert.equal(testHub.hub.db.prepare("PRAGMA foreign_key_check").all().length, 0);

    const retried = await testHub.hub.terminals.removeByIds([id], false);
    assert.equal(retried.terminals, 1);
    assert.equal(count("SELECT COUNT(*) AS n FROM usage_daily"), 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM terminals"), 0);
  });

  it("汇总批次之后新到的明细与汇总在删除终端行时一并清理，不触发外键冲突", async () => {
    const terminal = terminalFixture(12);
    testHub.hub.usage.ingest({ terminal, events: [usageEvent(1)] }, null);
    let injected = false;
    const spy = spyOnRuns(testHub.hub.db, {
      afterRun(run) {
        // 模拟终端在批间上传了新的用量：在最后一批汇总（不足一批）完成后写入一次。
        if (!injected && run.sql.includes("DELETE FROM usage_daily") && run.sql.includes("LIMIT")) {
          injected = true;
          testHub.hub.usage.ingest(
            { terminal, events: [usageEvent(2, { modelId: "model-late" })] },
            null,
          );
        }
      },
    });

    // 用一个晚于终端最后心跳的时刻判定离线，避免直接改库。
    await new TerminalStore(spy.db).removeByIds([terminal.id], false, Date.now() + 3_600_000);

    assert.ok(injected, "测试必须真的注入了批间写入");
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM usage_daily"), 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM terminals"), 0);
    assert.equal(testHub.hub.db.prepare("PRAGMA foreign_key_check").all().length, 0);
  });

  it("汇总批次按终端索引定位一批主键再逐行删除，其他终端的汇总不受影响", async () => {
    const removed = terminalFixture(8);
    const kept = terminalFixture(9);
    for (const terminal of [removed, kept]) {
      testHub.hub.usage.ingest(
        {
          terminal,
          events: [usageEvent(1), usageEvent(2, { modelId: "model-b" }), usageEvent(3)],
        },
        null,
      );
    }
    assert.equal(count("SELECT COUNT(*) AS n FROM usage_daily"), 4);
    const spy = spyOnRuns(testHub.hub.db);

    // 用一个晚于终端最后心跳的时刻判定离线，避免直接改库。
    await new TerminalStore(spy.db).removeByIds([removed.id], false, Date.now() + 3_600_000);

    assert.equal(
      count("SELECT COUNT(*) AS n FROM usage_daily WHERE terminal_id = ?", removed.id),
      0,
    );
    assert.equal(count("SELECT COUNT(*) AS n FROM usage_daily WHERE terminal_id = ?", kept.id), 2);
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage WHERE terminal_id = ?", kept.id), 3);

    const batch = spy.runs.find(isRollupBatch);
    assert.ok(batch, "必须有汇总批次删除");
    assert.deepEqual(batch.params, [removed.id, USAGE_DELETE_BATCH_ROWS]);
    assert.equal(batch.changes, 2);
    const plan = queryPlanLines(testHub.hub.db, batch);
    // 较新的 SQLite 会在子查询上追加 Bloom Filter，不影响主键与覆盖索引选择。
    const indexPlan = plan.filter((line) => !line.startsWith("CREATE BLOOM FILTER"));
    assert.equal(indexPlan.length, 3, plan.join("\n"));
    assert.match(
      indexPlan[0]!,
      /^SEARCH usage_daily USING PRIMARY KEY \(day=\? AND terminal_id=\? AND platform=\? AND app_version=\? AND provider_id=\? AND model_id=\?\)$/u,
    );
    assert.match(indexPlan[1]!, /^LIST SUBQUERY \d+$/u);
    assert.match(
      indexPlan[2]!,
      /^SEARCH usage_daily USING COVERING INDEX usage_daily_terminal \(terminal_id=\?\)$/u,
    );
    assert.equal(testHub.hub.db.prepare("PRAGMA foreign_key_check").all().length, 0);
  });

  it("预览不删除任何数据，也不产生写入", async () => {
    const id = seedTerminal(7, USAGE_DELETE_BATCH_ROWS + 5);
    const spy = spyOnRuns(testHub.hub.db);

    const summary = await new TerminalStore(spy.db).removeByIds([id], true);

    assert.equal(summary.usageRecords, USAGE_DELETE_BATCH_ROWS + 5);
    assert.equal(spy.runs.length, 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), USAGE_DELETE_BATCH_ROWS + 5);
  });
});
