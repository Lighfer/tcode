import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { loadHubConfig } from "../src/config.js";
import { createTestHub } from "./helpers.js";
import { terminalFixture } from "./terminalFixtures.js";
import { usageEvent } from "./usageFixtures.js";

const BASE_ENV = { HUB_DATA_DIR: "data-under-test" };
const DAY_MS = 86_400_000;

describe("用量明细保留期的环境变量", () => {
  it("缺省不清理明细", () => {
    assert.deepEqual(loadHubConfig(BASE_ENV).usage, { retentionDays: 0 });
  });

  it("0 与空字符串表示不清理，31 及以上的整数有效，去除首尾空白", () => {
    for (const [raw, expected] of [
      ["0", 0],
      ["  ", 0],
      ["31", 31],
      [" 365 ", 365],
    ] as const) {
      assert.deepEqual(
        loadHubConfig({ ...BASE_ENV, HUB_USAGE_RETENTION_DAYS: raw }).usage,
        { retentionDays: expected },
        `HUB_USAGE_RETENTION_DAYS=${JSON.stringify(raw)}`,
      );
    }
  });

  it("1 到 30、负数与非整数启动时直接报错，异常信息带上下限与当前值", () => {
    for (const value of ["1", "30", "-5", "31.5", "abc", "Infinity"]) {
      assert.throws(
        () => loadHubConfig({ ...BASE_ENV, HUB_USAGE_RETENTION_DAYS: value }),
        {
          message: `环境变量 HUB_USAGE_RETENTION_DAYS 必须是 0（不清理）或不小于 31 的整数，当前值: ${value}`,
        },
        `HUB_USAGE_RETENTION_DAYS=${value}`,
      );
    }
  });
});

describe("用量明细保留期：配置传到入库流程", () => {
  const readCounts = (testHub: Awaited<ReturnType<typeof createTestHub>>) =>
    testHub.hub.db
      .prepare(
        "SELECT (SELECT COUNT(*) FROM client_usage) AS details, (SELECT COUNT(*) FROM usage_daily) AS rollups",
      )
      .get() as { details: number; rollups: number };

  it("开启保留期后，早于截止时间的上报被忽略，窗口内的照常入库", async () => {
    const testHub = await createTestHub({ HUB_USAGE_RETENTION_DAYS: "31" });
    // 被忽略的事件会写一条警告，这里静音以免污染测试输出；警告内容在 usageRetention.test.ts 中断言。
    const warn = mock.method(console, "warn", () => undefined);
    try {
      const now = Date.now();
      testHub.hub.usage.ingest(
        {
          terminal: terminalFixture(61),
          events: [
            usageEvent(1, { startedAt: now - 40 * DAY_MS }),
            usageEvent(2, { startedAt: now - 10 * DAY_MS }),
          ],
        },
        null,
      );
      assert.deepEqual({ ...readCounts(testHub) }, { details: 1, rollups: 1 });
      assert.equal(warn.mock.callCount(), 1, "被忽略的事件写一条警告");
    } finally {
      warn.mock.restore();
      await testHub.dispose();
    }
  });

  it("缺省配置不拒收旧事件", async () => {
    const testHub = await createTestHub();
    try {
      testHub.hub.usage.ingest(
        {
          terminal: terminalFixture(62),
          events: [usageEvent(1, { startedAt: Date.now() - 400 * DAY_MS })],
        },
        null,
      );
      assert.deepEqual({ ...readCounts(testHub) }, { details: 1, rollups: 1 });
    } finally {
      await testHub.dispose();
    }
  });
});
