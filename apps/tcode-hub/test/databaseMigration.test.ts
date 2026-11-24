import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/store/database.js";
import { queryUsage } from "../src/usage/usageQuery.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { queryPlanLines, spyOnStatements } from "./statementSpy.js";
import { USAGE_TERMINALS, buildUsageDataset, ingestUsageDataset } from "./usageDataset.js";
import {
  expectedDailyRollup,
  expectedMetrics,
  expectedRows,
  readDailyRollup,
  usageQuery,
} from "./usageFixtures.js";

const ROLLUP_INDEXES = [
  "usage_daily_provider_model",
  "usage_daily_terminal",
  "usage_daily_version",
];

function indexNames(db: DatabaseSync, table: string): string[] {
  return (
    db.prepare(`SELECT name FROM pragma_index_list('${table}') ORDER BY name`).all() as {
      name: string;
    }[]
  ).map((row) => row.name);
}

function schemaVersion(db: DatabaseSync): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

describe("数据库迁移：用量按日汇总", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("新库带有汇总表与三个索引，明细表只保留按起始时间的索引", () => {
    assert.equal(schemaVersion(testHub.hub.db), 15);
    const rollup = indexNames(testHub.hub.db, "usage_daily").filter((name) =>
      name.startsWith("usage_daily_"),
    );
    assert.deepEqual(rollup, ROLLUP_INDEXES);
    const detail = indexNames(testHub.hub.db, "client_usage").filter((name) =>
      name.startsWith("client_usage_"),
    );
    assert.deepEqual(detail, ["client_usage_started"]);
  });

  it("从迁移前的结构升级：汇总由现有明细回填，内容与统计结果和逐条累计一致", () => {
    const dataset = buildUsageDataset();
    ingestUsageDataset(testHub, dataset);
    const databasePath = testHub.hub.paths.database;
    testHub.hub.db.close();

    // 还原成升级前（结构版本 12）的状态：没有汇总表，明细保持原样。
    // 分享表的 publisher_ip、ttl_ms、source_session_id、revoked_at 与索引由更晚的迁移添加，
    // 版本 12 的库里不存在，也要一并去掉，否则重放迁移会因列/索引已存在而失败。
    const legacy = new DatabaseSync(databasePath);
    legacy.exec(`
      DROP TABLE usage_daily;
      DROP INDEX shares_owner_mine;
      ALTER TABLE shares DROP COLUMN revoked_at;
      ALTER TABLE shares DROP COLUMN source_session_id;
      ALTER TABLE shares DROP COLUMN ttl_ms;
      ALTER TABLE shares DROP COLUMN publisher_ip;
      PRAGMA user_version = 12;
    `);
    legacy.close();

    const upgraded = openDatabase(databasePath);
    try {
      assert.equal(schemaVersion(upgraded), 15);
      assert.equal(
        (upgraded.prepare("SELECT COUNT(*) AS n FROM client_usage").get() as { n: number }).n,
        dataset.length,
        "明细全部保留",
      );
      assert.equal(
        (upgraded.prepare("PRAGMA integrity_check").get() as { integrity_check: string })
          .integrity_check,
        "ok",
      );
      assert.deepEqual(readDailyRollup(upgraded), expectedDailyRollup(dataset));

      const input = usageQuery(
        { from: "2024-03-01", to: "2024-03-05" },
        { groupBy: "model", pageSize: 100 },
      );
      const result = structuredClone(queryUsage(upgraded, input));
      assert.deepEqual(result.summary, expectedMetrics(expectedRows(dataset, input)));
      assert.equal(result.models.length, 4);
      assert.deepEqual(result.versions, ["0.0.17", "0.0.18"]);
      assert.equal(USAGE_TERMINALS.length, 4);

      const spy = spyOnStatements(upgraded);
      queryUsage(spy.db, input);
      const rollupLines = spy.statements
        .flatMap((statement) => queryPlanLines(upgraded, statement))
        .filter((line) => /^(SCAN|SEARCH) usage_daily\b/u.test(line));
      assert.ok(rollupLines.length >= 5, "统计与清单语句都读取汇总表");
    } finally {
      upgraded.close();
    }
  });

  it("没有明细的旧库升级后汇总表为空", () => {
    const databasePath = testHub.hub.paths.database;
    testHub.hub.db.close();
    const legacy = new DatabaseSync(databasePath);
    legacy.exec(`
      DROP TABLE usage_daily;
      DROP INDEX shares_owner_mine;
      ALTER TABLE shares DROP COLUMN revoked_at;
      ALTER TABLE shares DROP COLUMN source_session_id;
      ALTER TABLE shares DROP COLUMN ttl_ms;
      ALTER TABLE shares DROP COLUMN publisher_ip;
      PRAGMA user_version = 12;
    `);
    legacy.close();

    const upgraded = openDatabase(databasePath);
    try {
      assert.equal(schemaVersion(upgraded), 15);
      assert.deepEqual(readDailyRollup(upgraded), []);
    } finally {
      upgraded.close();
    }
  });

  it("再次打开已升级的库不会重复迁移，也不会重复回填", () => {
    const dataset = buildUsageDataset();
    ingestUsageDataset(testHub, dataset);
    const databasePath = testHub.hub.paths.database;
    testHub.hub.db.close();
    const reopened = openDatabase(databasePath);
    try {
      assert.equal(schemaVersion(reopened), 15);
      assert.deepEqual(readDailyRollup(reopened), expectedDailyRollup(dataset));
    } finally {
      reopened.close();
    }
  });
});
