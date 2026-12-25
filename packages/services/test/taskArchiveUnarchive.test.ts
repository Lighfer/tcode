import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TCodeTaskMeta } from "@tcode/shared";
import { TaskIndexRepo } from "../src/session/taskIndexRepo.js";
import { runTasksDatabaseMigrations } from "../src/session/tasksDatabase/migrations.js";

const { DatabaseSync } = createRequire(import.meta.url)(
  "node:sqlite",
) as typeof import("node:sqlite");

const DAY_MS = 24 * 60 * 60 * 1000;
const UNARCHIVED_MIGRATION_ID = "0007_task_unarchived_at";

function taskMeta(taskId: string, updatedAt: number): TCodeTaskMeta {
  return {
    taskId,
    traceId: `trace-${taskId}` as TCodeTaskMeta["traceId"],
    title: taskId,
    workspacePath: "/repo/demo",
    createdAt: 1,
    updatedAt,
    mode: "build",
    status: "completed",
  };
}

function hasTaskColumn(db: InstanceType<typeof DatabaseSync>, name: string): boolean {
  return (db.prepare("PRAGMA table_info(tasks)").all() as Array<{ name: string }>).some(
    (column) => column.name === name,
  );
}

test("任务库迁移幂等追加 unarchived_at，保留旧行且失败时整体回滚", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-task-unarchive-migration-"));
  try {
    const dbPath = join(dir, "tasks-index.sqlite");

    {
      const initialized = new DatabaseSync(dbPath);
      try {
        runTasksDatabaseMigrations(initialized);
        initialized
          .prepare(
            `INSERT INTO tasks (
              workspace_key, workspace_path, task_id, title, created_at, updated_at, meta_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run("/repo/demo", "/repo/demo", "legacy-task", "旧任务", 1, 2, "{}");
        // 还原为升级前账本与表结构：已有任务行不能被全表重写。
        initialized.exec("ALTER TABLE tasks DROP COLUMN unarchived_at");
        initialized
          .prepare("DELETE FROM tasks_schema_migration WHERE id = ?")
          .run(UNARCHIVED_MIGRATION_ID);
      } finally {
        initialized.close();
      }
    }

    {
      const upgraded = new DatabaseSync(dbPath);
      try {
        runTasksDatabaseMigrations(upgraded);
        assert.equal(hasTaskColumn(upgraded, "unarchived_at"), true);
        const legacyRow = upgraded
          .prepare("SELECT title, unarchived_at FROM tasks WHERE workspace_key = ? AND task_id = ?")
          .get("/repo/demo", "legacy-task") as { title: string; unarchived_at: number | null };
        assert.deepEqual({ ...legacyRow }, { title: "旧任务", unarchived_at: null });
        // 再次执行不会因列已存在而失败。
        runTasksDatabaseMigrations(upgraded);
      } finally {
        upgraded.close();
      }
    }

    const rollbackPath = join(dir, "tasks-index-rollback.sqlite");
    {
      const seeded = new DatabaseSync(rollbackPath);
      try {
        runTasksDatabaseMigrations(seeded);
        seeded.exec("ALTER TABLE tasks DROP COLUMN unarchived_at");
        seeded
          .prepare("DELETE FROM tasks_schema_migration WHERE id = ?")
          .run(UNARCHIVED_MIGRATION_ID);
        seeded.exec(`
          CREATE TRIGGER fail_unarchived_migration
          BEFORE INSERT ON tasks_schema_migration
          WHEN NEW.id = '${UNARCHIVED_MIGRATION_ID}'
          BEGIN
            SELECT RAISE(ABORT, 'injected migration failure');
          END;
        `);
      } finally {
        seeded.close();
      }
    }

    {
      const failed = new DatabaseSync(rollbackPath);
      try {
        assert.throws(() => runTasksDatabaseMigrations(failed), /injected migration failure/u);
        assert.equal(hasTaskColumn(failed, "unarchived_at"), false);
        assert.equal(
          failed
            .prepare("SELECT 1 FROM tasks_schema_migration WHERE id = ?")
            .get(UNARCHIVED_MIGRATION_ID),
          undefined,
        );
        failed.exec("DROP TRIGGER fail_unarchived_migration");
        runTasksDatabaseMigrations(failed);
        assert.equal(hasTaskColumn(failed, "unarchived_at"), true);
      } finally {
        failed.close();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test("手动取消归档写入当前时间，自动归档尊重水印边界与原有保护条件", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-task-unarchive-behavior-"));
  const repo = new TaskIndexRepo(join(dir, "tasks-index.sqlite"), 5_000);
  const originalNow = Date.now;
  try {
    await repo.ensureReady();
    const fixedNow = 2_000_000_000_000;
    const staleUpdatedAt = fixedNow - 40 * DAY_MS;
    for (const taskId of [
      "manual-unarchive",
      "already-expired",
      "boundary-equal",
      "pinned",
      "unread",
      "running",
    ]) {
      await repo.seedTaskMetaIfMissing(taskMeta(taskId, fixedNow));
    }
    const db = repo.getProjectStorageConnection();
    db.prepare(
      `UPDATE tasks
       SET updated_at = ?, task_status = 'completed', unread_at = NULL, pinned = 0, archived = 0
       WHERE workspace_key = ?`,
    ).run(staleUpdatedAt, "/repo/demo");
    db.prepare("UPDATE tasks SET archived = 1 WHERE workspace_key = ? AND task_id = ?").run(
      "/repo/demo",
      "manual-unarchive",
    );

    Date.now = () => fixedNow;
    await repo.updateTaskState({
      workspacePath: "/repo/demo",
      taskId: "manual-unarchive",
      patch: { archived: false },
    });
    const unarchived = db
      .prepare("SELECT unarchived_at FROM tasks WHERE workspace_key = ? AND task_id = ?")
      .get("/repo/demo", "manual-unarchive") as { unarchived_at: number };
    assert.equal(unarchived.unarchived_at, fixedNow);

    // 边界相等不算早于保留期，必须保持未归档；早 1ms 才进入自动归档候选。
    const cutoff = fixedNow - DAY_MS;
    db.prepare("UPDATE tasks SET unarchived_at = ? WHERE task_id = ?").run(
      cutoff - 1,
      "already-expired",
    );
    db.prepare("UPDATE tasks SET unarchived_at = ? WHERE task_id = ?").run(
      cutoff,
      "boundary-equal",
    );
    db.prepare("UPDATE tasks SET pinned = 1 WHERE task_id = ?").run("pinned");
    db.prepare("UPDATE tasks SET unread_at = ? WHERE task_id = ?").run(fixedNow, "unread");
    db.prepare("UPDATE tasks SET task_status = 'running' WHERE task_id = ?").run("running");

    const archived = await repo.archiveStaleTasks({
      workspacePath: "/repo/demo",
      olderThanDays: 1,
    });
    assert.deepEqual(
      archived.map((task) => task.taskId),
      ["already-expired"],
    );
    const states = Object.fromEntries(
      (
        db
          .prepare("SELECT task_id, archived FROM tasks WHERE workspace_key = ? AND deleted = 0")
          .all("/repo/demo") as Array<{ task_id: string; archived: number }>
      ).map((row) => [row.task_id, row.archived]),
    );
    assert.deepEqual(states, {
      "manual-unarchive": 0,
      "already-expired": 1,
      "boundary-equal": 0,
      pinned: 0,
      unread: 0,
      running: 0,
    });
  } finally {
    Date.now = originalNow;
    repo.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
