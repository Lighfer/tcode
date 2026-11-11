import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type { HubUsageEvent } from "@tcode/shared";
import { ClientUsageStore, USAGE_PRUNE_BATCH_ROWS } from "../src/usage/clientUsage.js";
import { startUsageRetention } from "../src/usage/usageRetention.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { queryPlanLines, spyOnRuns } from "./statementSpy.js";
import { terminalFixture } from "./terminalFixtures.js";
import {
  beijingTime,
  expectedDailyRollup,
  readDailyRollup,
  usageEvent,
  usageQuery,
} from "./usageFixtures.js";

const DAY_MS = 86_400_000;
const NOW = beijingTime("2024-06-01T12:00:00");
const RETENTION_DAYS = 31;
const CUTOFF = NOW - RETENTION_DAYS * DAY_MS;

describe("用量明细保留期：清理与旧事件拒收", () => {
  let testHub: TestHub;
  /** 注入给存储的当前时间；测试通过改它来「让时间流逝」。 */
  let clock: number;

  beforeEach(async () => {
    testHub = await createTestHub();
    clock = NOW;
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const storeFor = (retentionDays: number, db = testHub.hub.db) =>
    new ClientUsageStore(db, testHub.hub.terminals, { retentionDays, now: () => clock });

  /** 经默认存储（保留期 0，不拒收旧事件）写入历史事件，每批 100 条。 */
  function seed(terminalIndex: number, events: readonly HubUsageEvent[]): void {
    const terminal = terminalFixture(terminalIndex);
    for (let start = 0; start < events.length; start += 100) {
      testHub.hub.usage.ingest({ terminal, events: events.slice(start, start + 100) }, null);
    }
  }

  const oldEvents = (count: number): HubUsageEvent[] =>
    Array.from({ length: count }, (_, index) =>
      usageEvent(index + 1, { startedAt: CUTOFF - 3 * DAY_MS - index }),
    );
  const detailCount = (): number =>
    (testHub.hub.db.prepare("SELECT COUNT(*) AS n FROM client_usage").get() as { n: number }).n;
  const wideQuery = () => usageQuery({ from: "2024-04-01", to: "2024-06-03" }, { pageSize: 100 });

  it("按批删除早于截止时间的明细，汇总与统计结果不变，窗口内的明细保留", async () => {
    const oldCount = USAGE_PRUNE_BATCH_ROWS * 2 + 200;
    const recent = Array.from({ length: 30 }, (_, index) =>
      usageEvent(10_000 + index, { startedAt: NOW - 2 * DAY_MS }),
    );
    seed(71, [...oldEvents(oldCount), ...recent]);
    const rollupBefore = readDailyRollup(testHub.hub.db);
    const statsBefore = structuredClone(testHub.hub.usage.query(wideQuery()));
    assert.equal(detailCount(), oldCount + 30);

    const spy = spyOnRuns(testHub.hub.db);
    const result = await storeFor(RETENTION_DAYS, spy.db).pruneExpired();

    assert.deepEqual({ ...result }, { deleted: oldCount, cutoff: CUTOFF });
    const batches = spy.runs.filter((run) => run.sql.includes("DELETE FROM client_usage"));
    assert.deepEqual(
      batches.map((run) => run.changes),
      [USAGE_PRUNE_BATCH_ROWS, USAGE_PRUNE_BATCH_ROWS, 200],
    );
    assert.deepEqual(batches[0]!.params, [CUTOFF, USAGE_PRUNE_BATCH_ROWS]);
    assert.equal(detailCount(), 30, "窗口内的明细保留");
    assert.deepEqual(readDailyRollup(testHub.hub.db), rollupBefore, "汇总不变");
    assert.deepEqual(structuredClone(testHub.hub.usage.query(wideQuery())), statsBefore);

    // 过期明细由起始时间索引定位，而不是扫描整张明细表。
    const plan = queryPlanLines(testHub.hub.db, batches[0]!).join("\n");
    assert.match(plan, /client_usage_started \(started_at<\?\)/u, plan);
  });

  it("刚好整批时再试一次，空批结束清理", async () => {
    seed(72, oldEvents(USAGE_PRUNE_BATCH_ROWS));
    const spy = spyOnRuns(testHub.hub.db);

    const result = await storeFor(RETENTION_DAYS, spy.db).pruneExpired();

    assert.equal(result.deleted, USAGE_PRUNE_BATCH_ROWS);
    assert.deepEqual(
      spy.runs.map((run) => run.changes),
      [USAGE_PRUNE_BATCH_ROWS, 0],
    );
    assert.equal(detailCount(), 0);
  });

  it("保留期为 0 时不清理任何明细，也不返回截止时间", async () => {
    seed(73, oldEvents(5));
    const spy = spyOnRuns(testHub.hub.db);

    const result = await storeFor(0, spy.db).pruneExpired();

    assert.deepEqual({ ...result }, { deleted: 0, cutoff: null });
    assert.equal(spy.runs.length, 0);
    assert.equal(detailCount(), 5);
  });

  it("继续条件为否时在批边界停止", async () => {
    seed(74, oldEvents(USAGE_PRUNE_BATCH_ROWS * 2 + 50));
    const store = storeFor(RETENTION_DAYS);

    assert.equal((await store.pruneExpired(() => false)).deleted, 0);

    let allowed = 1;
    const oneBatch = await store.pruneExpired(() => allowed-- > 0);
    assert.equal(oneBatch.deleted, USAGE_PRUNE_BATCH_ROWS);
    assert.equal(detailCount(), USAGE_PRUNE_BATCH_ROWS + 50);
  });

  it("早于截止时间的事件被忽略，恰好等于截止时间与窗口内的照常入库，并写一条合并后的警告", () => {
    const warn = mock.method(console, "warn", () => undefined);
    try {
      const terminal = terminalFixture(75);
      const limited = storeFor(RETENTION_DAYS);
      const tooOld = usageEvent(1, { startedAt: CUTOFF - 1 });
      const atCutoff = usageEvent(2, { startedAt: CUTOFF });
      const recent = usageEvent(3, { startedAt: NOW - DAY_MS });

      limited.ingest({ terminal, events: [tooOld, atCutoff, recent] }, null);

      const ids = (
        testHub.hub.db.prepare("SELECT event_id FROM client_usage ORDER BY event_id").all() as {
          event_id: string;
        }[]
      ).map((row) => row.event_id);
      assert.deepEqual(ids, ["event-2", "event-3"]);
      assert.deepEqual(
        readDailyRollup(testHub.hub.db),
        expectedDailyRollup([
          { terminal, event: atCutoff },
          { terminal, event: recent },
        ]),
      );
      assert.equal(warn.mock.callCount(), 1);
      const message = String(warn.mock.calls[0]!.arguments[0]);
      for (const fragment of [
        `终端 ${terminal.id}`,
        "1 条用量记录早于保留期截止时间",
        new Date(CUTOFF).toISOString(),
        "保留 31 天",
        "已忽略",
      ]) {
        assert.ok(message.includes(fragment), `缺少 ${fragment}：${message}`);
      }

      // 同一终端 60 秒内再次出现被忽略的事件：只计数，不再写警告。
      limited.ingest({ terminal, events: [usageEvent(4, { startedAt: CUTOFF - 5 })] }, null);
      assert.equal(warn.mock.callCount(), 1);

      // 超过合并间隔后的下一条警告带上被合并的条数。
      clock += 61_000;
      limited.ingest(
        { terminal, events: [usageEvent(5, { startedAt: clock - RETENTION_DAYS * DAY_MS - 5 })] },
        null,
      );
      assert.equal(warn.mock.callCount(), 2);
      assert.match(String(warn.mock.calls[1]!.arguments[0]), /上一时段另有 1 条相同警告被合并/u);
    } finally {
      warn.mock.restore();
    }
  });

  it("明细被清理后重传同一事件被忽略，汇总不会重复累计", async () => {
    const warn = mock.method(console, "warn", () => undefined);
    try {
      const terminal = terminalFixture(76);
      const event = usageEvent(1, { startedAt: NOW - 20 * DAY_MS });
      storeFor(RETENTION_DAYS).ingest({ terminal, events: [event] }, null);
      const rollupBefore = readDailyRollup(testHub.hub.db);
      assert.equal(rollupBefore[0]!.request_count, 1);

      // 20 天后该事件已超出保留期，明细被清理。
      clock = NOW + 20 * DAY_MS;
      assert.equal((await storeFor(RETENTION_DAYS).pruneExpired()).deleted, 1);
      assert.equal(detailCount(), 0);

      // 客户端重传同一事件：被忽略，明细不回来，汇总不变。
      storeFor(RETENTION_DAYS).ingest({ terminal, events: [event] }, null);
      assert.equal(detailCount(), 0);
      assert.deepEqual(readDailyRollup(testHub.hub.db), rollupBefore);

      // 反例：不拒收旧事件的存储会把它当作新事件再累加一次，这正是保留期开启后必须忽略旧事件的原因。
      testHub.hub.usage.ingest({ terminal, events: [event] }, null);
      assert.equal(readDailyRollup(testHub.hub.db)[0]!.request_count, 2);
    } finally {
      warn.mock.restore();
    }
  });

  it("清理了其他明细之后，窗口内事件的更高 revision 仍能正确更新汇总", async () => {
    const terminal = terminalFixture(77);
    const expired = usageEvent(1, { startedAt: CUTOFF - 3 * DAY_MS });
    const alive = usageEvent(2, { startedAt: NOW - DAY_MS });
    seed(77, [expired, alive]);
    assert.equal((await storeFor(RETENTION_DAYS).pruneExpired()).deleted, 1);

    const revised = usageEvent(2, {
      revision: 2,
      status: "error",
      inputTokens: 4_321,
      startedAt: NOW - DAY_MS,
    });
    storeFor(RETENTION_DAYS).ingest({ terminal, events: [revised] }, null);

    assert.deepEqual(
      readDailyRollup(testHub.hub.db),
      expectedDailyRollup([
        { terminal, event: expired },
        { terminal, event: revised },
      ]),
      "已清理明细的事件仍计在汇总里，更新只改变窗口内的事件",
    );
  });
});

describe("用量明细保留期：定时清理", () => {
  const waitFor = async (condition: () => boolean, label: string): Promise<void> => {
    const deadline = Date.now() + 3_000;
    while (!condition()) {
      if (Date.now() > deadline) assert.fail(`等待超时：${label}`);
      await new Promise((resolveWait) => setTimeout(resolveWait, 5));
    }
  };
  const sleep = (ms: number) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

  it("保留期为 0 时不启动，也不调用清理", async () => {
    let calls = 0;
    const stop = startUsageRetention(
      {
        pruneExpired: async () => {
          calls += 1;
          return { deleted: 0, cutoff: null };
        },
      },
      0,
      5,
    );
    await sleep(40);
    stop();
    assert.equal(calls, 0);
  });

  it("启动时立即清理一次，之后按间隔重复；停止后不再调用，且继续条件随之翻转", async () => {
    const continueFlags: Array<() => boolean> = [];
    const valuesAtCall: boolean[] = [];
    const stop = startUsageRetention(
      {
        pruneExpired: async (shouldContinue = () => true) => {
          continueFlags.push(shouldContinue);
          valuesAtCall.push(shouldContinue());
          return { deleted: 0, cutoff: 0 };
        },
      },
      31,
      10,
    );
    assert.equal(continueFlags.length, 1, "启动时同步触发第一轮");
    await waitFor(() => continueFlags.length >= 3, "至少三轮清理");

    stop();
    const callsAtStop = continueFlags.length;
    await sleep(60);
    assert.equal(continueFlags.length, callsAtStop, "停止后不再启动新一轮");
    assert.ok(
      valuesAtCall.every((value) => value),
      "停止之前的每一轮都允许继续",
    );
    assert.equal(continueFlags.at(-1)!(), false, "停止后继续条件为否，进行中的清理在批边界收手");
  });

  it("清理失败只写错误日志，下一轮重试，不成为未处理的拒绝", async () => {
    const error = mock.method(console, "error", () => undefined);
    let calls = 0;
    const stop = startUsageRetention(
      {
        pruneExpired: async () => {
          calls += 1;
          if (calls === 1) throw new Error("注入故障：数据库暂时不可写");
          return { deleted: 0, cutoff: 0 };
        },
      },
      31,
      10,
    );
    try {
      await waitFor(() => calls >= 2, "失败之后的下一轮");
      assert.equal(error.mock.callCount(), 1);
      const message = String(error.mock.calls[0]!.arguments[0]);
      assert.match(message, /按保留期清理用量明细失败，将在下一轮重试/u);
      assert.match(message, /注入故障：数据库暂时不可写/u);
    } finally {
      stop();
      error.mock.restore();
    }
  });

  it("上一轮没结束时跳过本轮，不会交错", async () => {
    let calls = 0;
    let finishFirst: (() => void) | undefined;
    const stop = startUsageRetention(
      {
        pruneExpired: () => {
          calls += 1;
          if (calls > 1) return Promise.resolve({ deleted: 0, cutoff: 0 });
          return new Promise((resolvePrune) => {
            finishFirst = () => resolvePrune({ deleted: 0, cutoff: 0 });
          });
        },
      },
      31,
      5,
    );
    try {
      await sleep(60);
      assert.equal(calls, 1, "第一轮未结束时，到期的间隔不启动新一轮");
      finishFirst!();
      await waitFor(() => calls >= 2, "第一轮结束后的下一轮");
    } finally {
      stop();
    }
  });

  it("删除了明细时写一行信息日志，没有删除时不写", async () => {
    const info = mock.method(console, "log", () => undefined);
    let calls = 0;
    const stop = startUsageRetention(
      {
        pruneExpired: async () => {
          calls += 1;
          return calls === 1 ? { deleted: 1_234, cutoff: CUTOFF } : { deleted: 0, cutoff: CUTOFF };
        },
      },
      31,
      10,
    );
    try {
      await waitFor(() => calls >= 3, "至少三轮清理");
      assert.equal(info.mock.callCount(), 1);
      const message = String(info.mock.calls[0]!.arguments[0]);
      for (const fragment of [
        "已清理 1234 条",
        new Date(CUTOFF).toISOString(),
        "保留 31 天",
        "统计汇总不受影响",
      ]) {
        assert.ok(message.includes(fragment), `缺少 ${fragment}：${message}`);
      }
    } finally {
      stop();
      info.mock.restore();
    }
  });
});
