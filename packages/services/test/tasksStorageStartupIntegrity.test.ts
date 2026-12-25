import assert from "node:assert/strict";
import { closeSync, openSync, readSync, writeSync } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { hasTasksIndexWalFrames } from "../src/project-storage/startup-integrity.js";
import { verifyTasksIndexStorageIntegrity } from "../src/session/tasksDatabase/startup.js";

const { DatabaseSync } = createRequire(import.meta.url)(
  "node:sqlite",
) as typeof import("node:sqlite");

async function withTempDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "tcode-startup-integrity-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function createIndexedDatabase(path: string, indexName: string): number {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA page_size = 4096; PRAGMA journal_mode = DELETE;");
    db.exec(
      `CREATE TABLE tasks(task_id TEXT PRIMARY KEY, project_id TEXT);
       CREATE INDEX ${indexName} ON tasks(project_id);
       INSERT INTO tasks VALUES ('t1', 'p1'), ('t2', 'p2'), ('t3', 'p3');`,
    );
    return db.prepare("SELECT rootpage FROM sqlite_schema WHERE name = ?").get(indexName)
      ?.rootpage as number;
  } finally {
    db.close();
  }
}

function emptyIndexBtreePage(path: string, rootPage: number, pageSize = 4096): void {
  const fd = openSync(path, "r+");
  try {
    const header = Buffer.alloc(8);
    assert.equal(readSync(fd, header, 0, header.length, (rootPage - 1) * pageSize), header.length);
    header[3] = 0;
    header[4] = 0;
    header.writeUInt16BE(pageSize, 5);
    header[7] = 0;
    writeSync(fd, header, 0, header.length, (rootPage - 1) * pageSize);
  } finally {
    closeSync(fd);
  }
}

test("任务库可重建索引缺项时校验修复后重新可用", async () => {
  await withTempDirectory(async (directory) => {
    const path = join(directory, "tasks-index.sqlite");
    const rootPage = createIndexedDatabase(path, "idx_tasks_project");
    emptyIndexBtreePage(path, rootPage);

    const before = new DatabaseSync(path);
    try {
      const diagnostics = before.prepare("PRAGMA integrity_check(64)").all();
      assert.ok(
        diagnostics.some(
          (row) =>
            typeof row.integrity_check === "string" &&
            row.integrity_check.includes("missing from index idx_tasks_project"),
        ),
      );
    } finally {
      before.close();
    }

    const phases: string[] = [];
    const repaired = await verifyTasksIndexStorageIntegrity(path, (phase) => phases.push(phase));
    assert.equal(repaired, true);
    assert.ok(phases.includes("checking"));

    const after = new DatabaseSync(path);
    try {
      const diagnostics = after.prepare("PRAGMA integrity_check").all();
      assert.equal(diagnostics.length, 1);
      assert.equal(diagnostics[0]?.integrity_check, "ok");
      const rows = after
        .prepare("SELECT task_id FROM tasks WHERE project_id = ? ORDER BY task_id")
        .all("p2");
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.task_id, "t2");
    } finally {
      after.close();
    }
  });
});

test("非白名单索引损坏拒绝自动修复", async () => {
  await withTempDirectory(async (directory) => {
    const path = join(directory, "tasks-index.sqlite");
    const rootPage = createIndexedDatabase(path, "idx_custom_unknown");
    emptyIndexBtreePage(path, rootPage);

    await assert.rejects(
      () => verifyTasksIndexStorageIntegrity(path, () => undefined),
      (error: unknown) =>
        typeof error === "object" && error !== null && "kind" in error && error.kind === "corrupt",
    );
  });
});

test("WAL 证据识别无主库、空 WAL 与含完整帧的情况", async () => {
  await withTempDirectory(async (directory) => {
    const path = join(directory, "tasks-index.sqlite");
    assert.equal(await hasTasksIndexWalFrames(path), false);

    await writeFile(`${path}-wal`, Buffer.alloc(32));
    await assert.rejects(
      () => hasTasksIndexWalFrames(path),
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        "kind" in error &&
        error.kind === "open_failed",
    );

    await writeFile(path, "");
    await assert.rejects(
      () => hasTasksIndexWalFrames(path),
      (error: unknown) =>
        typeof error === "object" && error !== null && "kind" in error && error.kind === "corrupt",
    );

    const validMain = join(directory, "valid.sqlite");
    await writeFile(validMain, Buffer.from("sqlite-main"));
    const headerOnly = Buffer.alloc(32);
    headerOnly.writeUInt32BE(4096, 8);
    await writeFile(`${validMain}-wal`, headerOnly);
    assert.equal(await hasTasksIndexWalFrames(validMain), false);

    const withFrame = Buffer.alloc(32 + 24 + 4096);
    withFrame.writeUInt32BE(4096, 8);
    await writeFile(`${validMain}-wal`, withFrame);
    assert.equal(await hasTasksIndexWalFrames(validMain), true);
    assert.ok((await stat(validMain)).size > 0);
  });
});

test("空库与目录不会被当作可核验任务库", async () => {
  await withTempDirectory(async (directory) => {
    const path = join(directory, "empty.sqlite");
    const empty = new DatabaseSync(path);
    empty.close();
    await assert.rejects(
      () => verifyTasksIndexStorageIntegrity(path, () => undefined),
      (error: unknown) =>
        typeof error === "object" && error !== null && "kind" in error && error.kind === "corrupt",
    );
  });
});

test("设置锁内校验遇到其他写者时明确报告锁占用而不是原始 SQLITE_BUSY", async () => {
  await withTempDirectory(async (directory) => {
    const path = join(directory, "tasks-index.sqlite");
    createIndexedDatabase(path, "idx_tasks_project");
    const locker = new DatabaseSync(path);
    try {
      locker.exec("BEGIN IMMEDIATE");
      await assert.rejects(
        () => verifyTasksIndexStorageIntegrity(path, () => undefined, { waitForLock: false }),
        (error: unknown) =>
          typeof error === "object" &&
          error !== null &&
          "kind" in error &&
          error.kind === "lock_timeout" &&
          "message" in error &&
          typeof error.message === "string" &&
          error.message.includes("locked by another writer"),
      );
    } finally {
      locker.exec("ROLLBACK");
      locker.close();
    }
  });
});
