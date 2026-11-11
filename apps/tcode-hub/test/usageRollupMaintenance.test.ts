import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { HubUsageEvent } from "@tcode/shared";
import type { TerminalSyncInput } from "../src/store/terminals.js";
import { USAGE_GROUPS } from "../src/usage/usageInput.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { terminalFixture } from "./terminalFixtures.js";
import {
  beijingTime,
  expectedDailyRollup,
  expectedGroups,
  expectedMetrics,
  expectedRows,
  readDailyRollup,
  usageEvent,
  usageQuery,
  type StoredUsage,
} from "./usageFixtures.js";

const DAY_MS = 86_400_000;

describe("用量汇总维护：写入与更新", () => {
  let testHub: TestHub;
  const terminal = terminalFixture(41);

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const ingest = (events: HubUsageEvent[], source: TerminalSyncInput = terminal) =>
    testHub.hub.usage.ingest({ terminal: source, events }, "10.0.0.8");
  const rollup = () => readDailyRollup(testHub.hub.db);
  const stored = (...events: HubUsageEvent[]): StoredUsage[] =>
    events.map((event) => ({ terminal, event }));
  const detailRevision = (eventId: string): number =>
    (
      testHub.hub.db
        .prepare("SELECT revision FROM client_usage WHERE terminal_id = ? AND event_id = ?")
        .get(terminal.id, eventId) as { revision: number }
    ).revision;

  it("新事件累加到所属汇总行：同一天同模型合并，不同模型分行", () => {
    const events = [
      usageEvent(1),
      usageEvent(2, { status: "error", timeToFirstTokenMs: null, durationMs: 4_000 }),
      usageEvent(3, { modelId: "model-b", status: "cancelled" }),
    ];
    ingest(events);
    assert.deepEqual(rollup(), expectedDailyRollup(stored(...events)));
    assert.equal(rollup().length, 2);
  });

  it("相同 revision 的重复上报忽略，汇总不变", () => {
    const events = [usageEvent(1), usageEvent(2)];
    ingest(events);
    const before = rollup();
    ingest(events);
    ingest([events[0]!]);
    assert.deepEqual(rollup(), before);
    assert.deepEqual(rollup(), expectedDailyRollup(stored(...events)));
  });

  it("更低 revision 的上报忽略，明细与汇总保持较高 revision 的内容", () => {
    const latest = usageEvent(1, { revision: 3, status: "error", inputTokens: 900 });
    ingest([latest]);
    ingest([usageEvent(1, { revision: 2, status: "completed", inputTokens: 5 })]);
    ingest([usageEvent(1, { revision: 1 })]);
    assert.equal(detailRevision("event-1"), 3);
    assert.deepEqual(rollup(), expectedDailyRollup(stored(latest)));
  });

  it("更高 revision 覆盖明细并在同一汇总行内更新：状态、Token 与首 Token 耗时的有无都随之改变", () => {
    ingest([usageEvent(1), usageEvent(2)]);
    const updated = usageEvent(1, {
      revision: 2,
      status: "error",
      durationMs: 9_000,
      timeToFirstTokenMs: null,
      inputTokens: 700,
      outputTokens: 10,
      totalTokens: 710,
      retryCount: 2,
    });
    ingest([updated]);
    assert.equal(detailRevision("event-1"), 2);
    assert.deepEqual(rollup(), expectedDailyRollup(stored(updated, usageEvent(2))));

    // 反方向：首 Token 耗时由空变为有值，状态由失败变回成功。
    const restored = usageEvent(1, { revision: 3, timeToFirstTokenMs: 321 });
    ingest([restored]);
    assert.deepEqual(rollup(), expectedDailyRollup(stored(restored, usageEvent(2))));
  });

  it("更新使事件换到另一天、另一供应商或另一模型时，旧汇总行扣减，归零则删除", () => {
    const stay = usageEvent(1);
    const mover = usageEvent(2, {
      modelId: "model-b",
      startedAt: beijingTime("2024-03-02T09:00:00"),
    });
    ingest([stay, mover]);
    assert.equal(rollup().length, 2);

    // 换天：旧行只有这一条事件，归零后必须删除，统计里不能留下请求数为零的行。
    const nextDay = usageEvent(2, {
      revision: 2,
      modelId: "model-b",
      startedAt: beijingTime("2024-03-03T09:00:00"),
    });
    ingest([nextDay]);
    assert.deepEqual(rollup(), expectedDailyRollup(stored(stay, nextDay)));
    assert.ok(rollup().every((row) => row.request_count > 0));

    // 换供应商与模型：新旧行不同，旧行（仅此一条）删除，新行新建。
    const otherModel = usageEvent(2, {
      revision: 3,
      providerId: "hub:beta",
      modelId: "model-c",
      startedAt: beijingTime("2024-03-03T09:00:00"),
    });
    ingest([otherModel]);
    assert.deepEqual(rollup(), expectedDailyRollup(stored(stay, otherModel)));
    assert.ok(rollup().every((row) => row.request_count > 0));
  });

  it("旧汇总行还有别的事件时只扣减、不删除", () => {
    const first = usageEvent(1);
    const second = usageEvent(2, { inputTokens: 40, outputTokens: 4, totalTokens: 44 });
    ingest([first, second]);
    const moved = usageEvent(2, {
      revision: 2,
      modelId: "model-b",
      inputTokens: 40,
      outputTokens: 4,
      totalTokens: 44,
    });
    ingest([moved]);
    assert.deepEqual(rollup(), expectedDailyRollup(stored(first, moved)));
    assert.equal(rollup().length, 2);
  });

  it("平台与版本沿用事件首次入库时所属终端的值，更新与新事件分别归属各自的汇总行", () => {
    const original = usageEvent(1);
    ingest([original]);

    // 同一台终端升级后版本变了：旧事件的修订仍记在旧版本上，升级后的新事件记在新版本上。
    const upgraded = terminalFixture(41, { appVersion: "0.0.19" });
    const revised = usageEvent(1, { revision: 2, inputTokens: 123 });
    const added = usageEvent(2);
    ingest([revised, added], upgraded);

    assert.deepEqual(
      rollup(),
      expectedDailyRollup([
        { terminal, event: revised },
        { terminal: upgraded, event: added },
      ]),
    );
    assert.deepEqual(
      rollup().map((row) => row.app_version),
      ["0.0.18", "0.0.19"],
    );
  });

  it("汇总缺少明细对应的行时整批失败并回滚，错误带终端、事件与汇总键", () => {
    ingest([usageEvent(1)]);
    // 模拟汇总表被外部改动：明细还在，对应汇总行没了。
    testHub.hub.db.exec("DELETE FROM usage_daily");

    // 新事件换了模型，不会重新建出旧事件所在的汇总行，否则扣减会误以为一致。
    assert.throws(
      () =>
        ingest([
          usageEvent(2, { modelId: "model-b" }),
          usageEvent(1, { revision: 2, inputTokens: 999 }),
        ]),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /用量汇总缺少与明细对应的行/u);
        for (const fragment of [
          `终端 ${terminal.id}`,
          "事件 event-1",
          "日期 2024-03-01",
          "平台 win32",
          "版本 0.0.18",
          "供应商 hub:alpha",
          "模型 model-a",
          "命中 0 行，期望 1 行",
        ]) {
          assert.ok(error.message.includes(fragment), `缺少 ${fragment}：${error.message}`);
        }
        return true;
      },
    );

    assert.equal(detailRevision("event-1"), 1, "更新被回滚，明细保持原 revision");
    const second = testHub.hub.db
      .prepare("SELECT COUNT(*) AS n FROM client_usage WHERE event_id = 'event-2'")
      .get() as { n: number };
    assert.equal(second.n, 0, "同批次先写入的新事件也被回滚");
    assert.deepEqual(rollup(), [], "汇总没有被补写");
  });
});

/** 固定种子的 mulberry32 序列，返回 [0, modulo) 内的整数。 */
function createSequence(seed: number): (modulo: number) => number {
  let state = seed >>> 0;
  return (modulo) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296) * modulo);
  };
}

describe("用量汇总维护：随机上报序列与参照实现一致", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("新事件、重复、更高与更低 revision、换日换模型、终端升级版本混合出现，每个批次后汇总都等于逐条累计", () => {
    const next = createSequence(20_260_511);
    // 同一台终端的两个版本：升级前后各自登记，事件首次入库时的版本决定其汇总行。
    const variants = [
      [
        terminalFixture(51, { platform: "win32", appVersion: "0.0.17" }),
        terminalFixture(51, { platform: "win32", appVersion: "0.0.18" }),
      ],
      [
        terminalFixture(52, { platform: "darwin", appVersion: "0.0.18" }),
        terminalFixture(52, { platform: "darwin", appVersion: "0.0.18" }),
      ],
      [
        terminalFixture(53, { platform: "linux", appVersion: "0.0.17" }),
        terminalFixture(53, { platform: "linux", appVersion: "0.0.19" }),
      ],
    ] as const;
    const models = [
      { providerId: "hub:alpha", modelId: "model-a" },
      { providerId: "hub:alpha", modelId: "model-b" },
      { providerId: "hub:beta", modelId: "model-a" },
    ] as const;
    const statuses = ["completed", "error", "cancelled"] as const;
    const model = new Map<string, StoredUsage>();
    const firstDay = beijingTime("2024-03-01T00:00:00");

    for (let batch = 0; batch < 400; batch += 1) {
      const terminalIndex = next(variants.length);
      const source = variants[terminalIndex]![next(2)]!;
      const events = new Map<string, HubUsageEvent>();
      const size = 1 + next(6);
      while (events.size < size) {
        const serial = next(40);
        const inputTokens = next(5_000);
        const outputTokens = next(2_000);
        const event = usageEvent(serial, {
          eventId: `t${terminalIndex}-event-${serial}`,
          revision: 1 + next(4),
          ...models[next(models.length)]!,
          status: statuses[next(statuses.length)]!,
          // 六天内的随机毫秒，日界附近的事件也会出现。
          startedAt: firstDay + next(6 * DAY_MS),
          durationMs: next(60_000),
          timeToFirstTokenMs: next(3) === 0 ? null : next(3_000),
          inputTokens,
          outputTokens,
          reasoningTokens: next(500),
          cacheReadTokens: next(900),
          cacheWriteTokens: next(300),
          totalTokens: inputTokens + outputTokens,
          retryCount: next(3),
        });
        events.set(event.eventId, event);
      }

      for (const event of events.values()) {
        const key = `${source.id}|${event.eventId}`;
        const existing = model.get(key);
        if (!existing) model.set(key, { terminal: source, event });
        else if (event.revision > existing.event.revision) {
          // 平台与版本沿用首次入库时的终端，只有事件内容被覆盖。
          model.set(key, { terminal: existing.terminal, event });
        }
      }
      testHub.hub.usage.ingest({ terminal: source, events: [...events.values()] }, "10.0.0.8");

      assert.deepEqual(
        readDailyRollup(testHub.hub.db),
        expectedDailyRollup([...model.values()]),
        `第 ${batch + 1} 批之后汇总与逐条累计不一致`,
      );
    }

    // 混合数据确实覆盖了各种情形，否则上面的逐批比较没有意义。
    const finalRows = [...model.values()];
    assert.ok(finalRows.length > 60, `事件数 ${finalRows.length} 太少`);
    assert.ok(
      finalRows.some((row) => row.event.revision > 1),
      "没有出现 revision 更新",
    );
    assert.ok(
      new Set(finalRows.map((row) => row.terminal.appVersion)).size >= 3,
      "没有覆盖多个终端版本",
    );

    // 统计查询（汇总、分组、趋势）与参照实现一致，并且汇总表里没有请求数为零的行。
    assert.ok(readDailyRollup(testHub.hub.db).every((row) => row.request_count > 0));
    const range = usageQuery({ from: "2024-03-01", to: "2024-03-06" }, { pageSize: 100 });
    for (const groupBy of USAGE_GROUPS) {
      const input = { ...range, groupBy };
      const result = structuredClone(testHub.hub.usage.query(input));
      const inRange = expectedRows(finalRows, input);
      assert.deepEqual(result.summary, expectedMetrics(inRange), `${groupBy} 汇总`);
      assert.deepEqual(result.rows, expectedGroups(inRange, groupBy), `${groupBy} 分组`);
    }
  });
});
