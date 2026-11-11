import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/store/database.js";

/** PRAGMA 查询只返回一列，列名随 PRAGMA 而变，这里统一取第一列的值。 */
function pragmaValue(db: DatabaseSync, name: string): unknown {
  const row = db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>;
  return Object.values(row)[0];
}

describe("数据库连接设置", () => {
  it("使用 WAL、NORMAL 同步、外键约束与 5 秒忙等待", async () => {
    const root = await mkdtemp(join(tmpdir(), "tcode-hub-pragma-"));
    const db = openDatabase(join(root, "hub.sqlite"));
    try {
      assert.equal(pragmaValue(db, "journal_mode"), "wal");
      // synchronous 的取值：0 OFF、1 NORMAL、2 FULL、3 EXTRA。
      assert.equal(pragmaValue(db, "synchronous"), 1);
      assert.equal(pragmaValue(db, "foreign_keys"), 1);
      assert.equal(pragmaValue(db, "busy_timeout"), 5000);
    } finally {
      db.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  it("NORMAL 同步下已提交的数据在连接关闭重开后完整保留", async () => {
    const root = await mkdtemp(join(tmpdir(), "tcode-hub-pragma-"));
    const path = join(root, "hub.sqlite");
    const first = openDatabase(path);
    try {
      first.exec("CREATE TABLE IF NOT EXISTS pragma_probe(id INTEGER PRIMARY KEY, value TEXT)");
      const insert = first.prepare("INSERT INTO pragma_probe(value) VALUES (?)");
      for (let index = 0; index < 200; index += 1) insert.run(`value-${index}`);
    } finally {
      first.close();
    }

    const reopened = openDatabase(path);
    try {
      const row = reopened.prepare("SELECT COUNT(*) AS count FROM pragma_probe").get() as {
        count: number;
      };
      assert.equal(row.count, 200);
      assert.equal(pragmaValue(reopened, "integrity_check"), "ok");
    } finally {
      reopened.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
