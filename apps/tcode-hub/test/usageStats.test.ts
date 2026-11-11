import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { HubUsageEvent } from "@tcode/shared";
import {
  USAGE_GROUPS,
  USAGE_SORTS,
  type UsageGroup,
  type UsageQuery,
} from "../src/usage/usageInput.js";
import { createAdminTestHub, callAdmin } from "./adminFixtures.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { terminalFixture } from "./terminalFixtures.js";
import { USAGE_TERMINALS, buildUsageDataset, ingestUsageDataset } from "./usageDataset.js";
import {
  beijingTime,
  expectedGroups,
  expectedMetrics,
  expectedRows,
  usageEvent,
  usageQuery,
} from "./usageFixtures.js";

/** node:sqlite 返回无原型对象，转成普通对象后才能与期望值做严格深度比较；字段值不变。 */
function queryPlain(testHub: TestHub, input: UsageQuery) {
  return structuredClone(testHub.hub.usage.query(input));
}

describe("用量统计：查询口径", () => {
  let testHub: TestHub;
  const dataset = buildUsageDataset();

  before(async () => {
    testHub = await createTestHub();
    ingestUsageDataset(testHub, dataset);
  });

  after(async () => {
    await testHub.dispose();
  });

  const query = (overrides: Partial<UsageQuery> = {}, to = "2024-03-05") =>
    usageQuery({ from: "2024-03-01", to }, overrides);

  it("测试数据覆盖全部模型、状态、平台、版本与每天，否则分组与筛选的断言会落空", () => {
    const distinct = (pick: (row: (typeof dataset)[number]) => string) =>
      new Set(dataset.map(pick)).size;
    assert.equal(
      distinct((row) => `${row.event.providerId}/${row.event.modelId}`),
      4,
    );
    assert.equal(
      distinct((row) => row.event.providerId),
      2,
    );
    assert.equal(
      distinct((row) => row.event.status),
      3,
    );
    assert.equal(
      distinct((row) => row.terminal.platform),
      3,
    );
    assert.equal(
      distinct((row) => row.terminal.appVersion),
      2,
    );
    assert.equal(
      distinct((row) =>
        String(Math.floor((row.event.startedAt - beijingTime("2024-03-01T00:00:00")) / 86_400_000)),
      ),
      5,
    );
    for (const terminal of USAGE_TERMINALS) {
      const own = dataset.filter((row) => row.terminal === terminal);
      assert.ok(new Set(own.map((row) => row.event.modelId)).size >= 2, terminal.id);
    }
  });

  it("汇总、分组与趋势与逐条累计的期望值一致（每个维度）", () => {
    for (const groupBy of USAGE_GROUPS) {
      const input = query({ groupBy });
      const result = queryPlain(testHub, input);
      const inRange = expectedRows(dataset, input);
      const groups = expectedGroups(inRange, groupBy);
      assert.deepEqual(result.summary, expectedMetrics(inRange), `${groupBy} 汇总`);
      assert.equal(result.total, groups.length, `${groupBy} 分组总数`);
      assert.deepEqual(result.rows, groups.slice(0, 25), `${groupBy} 分组行`);
      assert.deepEqual(
        result.trend,
        expectedGroups(inRange, "day").sort((left, right) => (left.key < right.key ? -1 : 1)),
        `${groupBy} 趋势`,
      );
      assert.equal(result.groupBy, groupBy);
      assert.equal(result.from, input.from);
      assert.equal(result.to, input.to);
    }
  });

  it("每个排序指标的升降序都按「指标、分组键升序」排列", () => {
    for (const groupBy of ["model", "terminal", "day"] as const) {
      for (const sort of USAGE_SORTS) {
        for (const order of ["desc", "asc"] as const) {
          const input = query({ groupBy, sort, order, pageSize: 100 });
          const result = queryPlain(testHub, input);
          const groups = expectedGroups(expectedRows(dataset, input), groupBy, sort, order);
          assert.deepEqual(
            result.rows.map((row) => row.key),
            groups.map((row) => row.key),
            `${groupBy} ${sort} ${order}`,
          );
        }
      }
    }
  });

  it("分组并列时按分组键升序，分页切片与总数一致", () => {
    const input = query({ groupBy: "terminal", pageSize: 2 });
    const groups = expectedGroups(expectedRows(dataset, input), "terminal");
    const first = queryPlain(testHub, { ...input, page: 1 });
    const second = queryPlain(testHub, { ...input, page: 2 });
    const beyond = queryPlain(testHub, { ...input, page: 3 });
    assert.equal(first.total, 4);
    assert.deepEqual(first.rows, groups.slice(0, 2));
    assert.deepEqual(second.rows, groups.slice(2, 4));
    assert.deepEqual(beyond.rows, []);
    assert.equal(beyond.total, 4, "超出末页时总数不变");
    assert.equal(first.page, 1);
    assert.equal(first.pageSize, 2);
    const [third, fourth] = second.rows;
    assert.equal(third!.requestCount, fourth!.requestCount, "后两个终端请求数相同");
    assert.equal(third!.key, USAGE_TERMINALS[2]!.id, "并列时安装标识较小的排在前面");
    assert.equal(fourth!.key, USAGE_TERMINALS[3]!.id);
  });

  it("日期范围含起点、不含终点，日界按北京时间", () => {
    const input = query({ groupBy: "day" }, "2024-03-03");
    const bounded = { ...input, from: beijingTime("2024-03-03T00:00:00") };
    const result = queryPlain(testHub, bounded);
    const inRange = expectedRows(dataset, bounded);
    assert.deepEqual(result.summary, expectedMetrics(inRange));
    const eventIds = inRange.map((row) => row.event.eventId);
    assert.ok(eventIds.includes("edge-range-start"), "恰好等于起点的记录计入");
    assert.ok(eventIds.includes("edge-last-millisecond"), "终点日最后一毫秒计入");
    assert.ok(!eventIds.includes("edge-next-day-start"), "恰好等于终点的记录不计入");
    assert.deepEqual(
      result.trend.map((row) => row.key),
      ["2024-03-03"],
    );
  });

  it("每种筛选及其组合都与期望值一致", () => {
    const filters: Partial<UsageQuery>[] = [
      { terminalId: USAGE_TERMINALS[2]!.id },
      { modelId: "model-a" },
      { providerId: "hub:beta" },
      { providerId: "hub:alpha", modelId: "model-b" },
      { platform: "win32" },
      { appVersion: "0.0.17" },
      { platform: "win32", appVersion: "0.0.17", modelId: "model-a" },
      { terminalId: USAGE_TERMINALS[0]!.id, providerId: "hub:beta", platform: "darwin" },
    ];
    for (const filter of filters) {
      for (const groupBy of ["terminal", "model", "day"] as const satisfies readonly UsageGroup[]) {
        const input = query({ ...filter, groupBy, pageSize: 100 });
        const result = queryPlain(testHub, input);
        const inRange = expectedRows(dataset, input);
        assert.deepEqual(result.summary, expectedMetrics(inRange), JSON.stringify(filter));
        assert.deepEqual(result.rows, expectedGroups(inRange, groupBy), JSON.stringify(filter));
      }
    }
  });

  it("范围内没有记录时汇总为零且首 Token 平均为空，筛选清单不受范围影响", () => {
    const empty = queryPlain(
      testHub,
      usageQuery({ from: "2023-01-01", to: "2023-01-07" }, { groupBy: "model" }),
    );
    assert.deepEqual(empty.summary, expectedMetrics([]));
    assert.equal(empty.summary.averageTtftMs, null);
    assert.deepEqual(empty.rows, []);
    assert.deepEqual(empty.trend, []);
    assert.equal(empty.total, 0);
    assert.ok(empty.models.length > 0, "清单列出库内全部取值，不随日期范围缩小");
  });

  it("模型与版本清单列出库内全部取值，按供应商、模型与版本升序", () => {
    const result = queryPlain(
      testHub,
      query({ providerId: "hub:beta", appVersion: "0.0.18", groupBy: "provider" }),
    );
    const models = [
      ...new Map(
        dataset.map((row) => [
          `${row.event.providerId}\u0000${row.event.modelId}`,
          { providerId: row.event.providerId, modelId: row.event.modelId },
        ]),
      ).values(),
    ].sort(
      (left, right) =>
        (left.providerId < right.providerId ? -1 : left.providerId > right.providerId ? 1 : 0) ||
        (left.modelId < right.modelId ? -1 : left.modelId > right.modelId ? 1 : 0),
    );
    assert.deepEqual(result.models, models);
    assert.deepEqual(result.versions, ["0.0.17", "0.0.18"]);
  });
});

describe("用量统计：缺失首 Token 耗时与平均口径", () => {
  let testHub: TestHub;
  const terminal = terminalFixture(31);

  before(async () => {
    testHub = await createTestHub();
    testHub.hub.usage.ingest(
      {
        terminal,
        events: [
          usageEvent(1, { timeToFirstTokenMs: null, durationMs: 1000 }),
          usageEvent(2, { timeToFirstTokenMs: 100, durationMs: 2000 }),
          usageEvent(3, { timeToFirstTokenMs: 300, durationMs: 3000 }),
          usageEvent(4, {
            providerId: "hub:gamma",
            modelId: "silent",
            timeToFirstTokenMs: null,
            durationMs: 500,
          }),
        ],
      },
      null,
    );
  });

  after(async () => {
    await testHub.dispose();
  });

  it("首 Token 平均只对有值的记录取平均，全为空时为 null；平均耗时以请求数为分母", () => {
    const result = queryPlain(
      testHub,
      usageQuery({ from: "2024-03-01", to: "2024-03-01" }, { groupBy: "provider" }),
    );
    const byKey = new Map(result.rows.map((row) => [row.key, row]));
    assert.equal(byKey.get("hub:alpha")?.averageTtftMs, 200, "(100 + 300) / 2，忽略空值");
    assert.equal(byKey.get("hub:alpha")?.averageDurationMs, 2000, "(1000 + 2000 + 3000) / 3");
    assert.equal(byKey.get("hub:gamma")?.averageTtftMs, null);
    assert.equal(result.summary.averageTtftMs, 200);
    assert.equal(result.summary.requestCount, 4);
  });
});

describe("用量上报：按 (终端, 事件, 版本) 幂等接纳", () => {
  let testHub: TestHub;
  const terminal = terminalFixture(11);

  before(async () => {
    testHub = await createTestHub();
  });

  after(async () => {
    await testHub.dispose();
  });

  const read = () =>
    queryPlain(
      testHub,
      usageQuery({ from: "2024-03-01", to: "2024-03-01" }, { groupBy: "provider" }),
    ).summary;
  const send = (event: HubUsageEvent) =>
    testHub.hub.usage.ingest({ terminal, events: [event] }, null);

  it("更高版本替换旧值，重复与更低版本被忽略，请求数不累加", () => {
    send(usageEvent(1, { revision: 2, totalTokens: 700, inputTokens: 600, outputTokens: 100 }));
    assert.equal(read().requestCount, 1);
    assert.equal(read().totalTokens, 700);

    send(usageEvent(1, { revision: 1, totalTokens: 9_999 }));
    assert.equal(read().totalTokens, 700, "更低版本不覆盖");

    send(usageEvent(1, { revision: 2, totalTokens: 8_888 }));
    assert.equal(read().totalTokens, 700, "相同版本不覆盖");

    send(usageEvent(1, { revision: 3, totalTokens: 900, status: "error" }));
    const summary = read();
    assert.equal(summary.requestCount, 1);
    assert.equal(summary.totalTokens, 900);
    assert.equal(summary.errorCount, 1);
    assert.equal(summary.successCount, 0);
  });

  it("同一事件标识在不同终端各自计数", () => {
    const other = terminalFixture(12);
    testHub.hub.usage.ingest(
      { terminal: other, events: [usageEvent(1, { totalTokens: 5 })] },
      null,
    );
    const result = queryPlain(
      testHub,
      usageQuery({ from: "2024-03-01", to: "2024-03-01" }, { groupBy: "terminal" }),
    );
    assert.equal(result.total, 2);
    assert.equal(result.summary.requestCount, 2);
  });

  it("凭据与已登记终端不符时整批回滚，不写入任何用量", () => {
    const impostor = { ...terminal, credential: "other-credential".padEnd(43, "y") };
    const existing = read().requestCount;
    assert.throws(
      () =>
        testHub.hub.usage.ingest(
          { terminal: impostor, events: [usageEvent(50), usageEvent(51)] },
          null,
        ),
      { message: "终端凭据不匹配" },
    );
    assert.equal(read().requestCount, existing);
  });
});

describe("用量上报接口与统计管理接口", () => {
  let testHub: TestHub;
  const terminal = terminalFixture(21);

  before(async () => {
    testHub = await createAdminTestHub();
  });

  after(async () => {
    await testHub.dispose();
  });

  const post = (body: unknown, headers: Record<string, string> = {}) =>
    testHub.app.request("http://hub.test/api/v1/client/usage", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  it("合法批次返回接纳数量并登记终端，响应禁止缓存", async () => {
    const response = await post({ terminal, events: [usageEvent(1), usageEvent(2)] });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      code: 0,
      success: true,
      msg: "ok",
      data: { accepted: 2 },
    });
    assert.deepEqual(
      testHub.hub.terminals.list().map((item) => item.id),
      [terminal.id],
    );
  });

  it("凭据与已登记终端不符返回 403，格式不合法返回 400，均不写入", async () => {
    const wrongCredential = await post({
      terminal: { ...terminal, credential: "wrong-credential".padEnd(43, "z") },
      events: [usageEvent(3)],
    });
    assert.equal(wrongCredential.status, 403);

    const malformed = await post({ terminal, events: [{ eventId: "only-id" }] });
    assert.equal(malformed.status, 400);
    assert.equal(((await malformed.json()) as { msg: string }).msg, "用量批次格式不正确");

    const unknownField = await post({
      terminal,
      events: [{ ...usageEvent(4), prompt: "不应被接收" }],
    });
    assert.equal(unknownField.status, 400);

    const range = usageQuery({ from: "2024-03-01", to: "2024-03-01" });
    assert.equal(queryPlain(testHub, range).summary.requestCount, 2);
  });

  it("批次内重复事件、过远的未来时间、空批次与超过 100 条都被拒绝", async () => {
    const duplicate = await post({ terminal, events: [usageEvent(5), usageEvent(5)] });
    assert.equal(duplicate.status, 400);

    const future = await post({
      terminal,
      events: [usageEvent(6, { startedAt: Date.now() + 2 * 86_400_000 })],
    });
    assert.equal(future.status, 400);

    assert.equal((await post({ terminal, events: [] })).status, 400);

    const tooMany = await post({
      terminal,
      events: Array.from({ length: 101 }, (_, index) => usageEvent(100 + index)),
    });
    assert.equal(tooMany.status, 400);
  });

  it("请求体超过 128 KiB 返回 413，不是合法 JSON 返回 400", async () => {
    const oversized = await post(
      JSON.stringify({ terminal, events: [], padding: "x".repeat(130 * 1024) }),
    );
    assert.equal(oversized.status, 413);
    assert.equal((await post("{not json")).status, 400);
  });

  it("管理接口需要凭据，返回统计、清单与终端列表，非法筛选返回 400", async () => {
    const denied = await callAdmin(testHub, "GET", "/usage", { credential: null });
    assert.equal(denied.status, 401);

    const ok = await callAdmin<{
      summary: { requestCount: number };
      rows: { key: string }[];
      models: { providerId: string; modelId: string }[];
      versions: string[];
      terminals: { id: string }[];
      total: number;
    }>(testHub, "GET", "/usage?from=2024-03-01&to=2024-03-01&groupBy=model&pageSize=5");
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.summary.requestCount, 2);
    assert.deepEqual(
      ok.body.data.rows.map((row) => row.key),
      ["hub:alpha / model-a"],
    );
    assert.deepEqual(ok.body.data.models, [{ providerId: "hub:alpha", modelId: "model-a" }]);
    assert.deepEqual(ok.body.data.versions, ["0.0.18"]);
    assert.deepEqual(
      ok.body.data.terminals.map((item) => item.id),
      [terminal.id],
    );

    for (const bad of [
      "from=2024-13-01",
      "from=2024-03-05&to=2024-03-01",
      "from=2020-01-01&to=2024-03-01",
      "groupBy=unknown",
      "sort=nope",
      "pageSize=101",
      "terminalId=not-a-uuid",
      "platform=amiga",
    ]) {
      const response = await callAdmin(testHub, "GET", `/usage?${bad}`);
      assert.equal(response.status, 400, bad);
      assert.equal(response.body.msg, "统计筛选条件不正确，请核对日期、分组和排序");
    }
  });
});
