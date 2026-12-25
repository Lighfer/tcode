import type { DatabaseMigrationFacts } from "@tcode/shared";
import { mkdir, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
// 与既有 Repo 一致：避免构建器把 node:sqlite 改写成不存在的 npm sqlite 包。
const { DatabaseSync } = createRequire(import.meta.url)(
  "node:sqlite",
) as typeof import("node:sqlite");
import { TaskIndexRepo } from "#src/session/taskIndexRepo.js";
import { AutomationRepo } from "#src/session/automationRepo.js";
import { OffPeakTaskRepo } from "#src/session/offPeakTaskRepo.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import {
  checkTasksIndexIntegrity,
  isNativeTasksStorageCorruption,
} from "#src/project-storage/startup-integrity.js";
import {
  runTasksDatabaseMigrations,
  inspectTasksMigrationKind,
} from "#src/session/tasksDatabase/migrations.js";
import {
  markTasksStorageMigrated,
  markTasksStoragePrepared,
} from "#src/session/tasksDatabase/prepared.js";

type TasksStoragePhase =
  | "checking"
  | "waiting_for_lock"
  | "migrating"
  | "maintaining"
  | "committing"
  | "ready";
const LOCK_WAIT_MS = 60 * 60_000;
const log = createServiceLogger("tasks-storage-startup");
type StorageProgress = (phase: TasksStoragePhase, migration?: DatabaseMigrationFacts) => void;

export async function verifyTasksIndexStorageIntegrity(
  path: string,
  report: StorageProgress,
  { waitForLock = true }: { waitForLock?: boolean } = {},
): Promise<boolean> {
  report("checking");
  const main = await stat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!main) {
    throw Object.assign(new Error("Task storage WAL has no main database"), {
      kind: "open_failed",
    });
  }
  if (!main.isFile() || main.size === 0) {
    throw Object.assign(new Error("Task storage has an invalid empty main database"), {
      kind: "corrupt",
    });
  }
  // 只核验已有主库；即使主库此时消失，也不允许 SQLite 隐式新建空库。
  const uri = pathToFileURL(path);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(uri.href);
  let repaired: string[];
  let closeFailure: unknown;
  try {
    db.exec("PRAGMA busy_timeout = 25; PRAGMA trusted_schema = OFF");
    if (waitForLock) {
      const deadline = Date.now() + LOCK_WAIT_MS;
      let waiting = false;
      for (;;) {
        try {
          db.exec("BEGIN IMMEDIATE");
          break;
        } catch (error) {
          const code = (error as { errcode?: number }).errcode;
          if (typeof code !== "number" || (code & 0xff) !== 5) throw error;
          if (Date.now() >= deadline)
            throw Object.assign(new Error("Task storage lock wait expired", { cause: error }), {
              kind: "lock_timeout",
            });
          if (!waiting) {
            waiting = true;
            report("waiting_for_lock");
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 100));
        }
      }
    } else {
      // 选中迁移凭据校验持有设置锁，不在锁内排队等待其他数据库写者。
      try {
        db.exec("BEGIN IMMEDIATE");
      } catch (error) {
        const code = (error as { errcode?: number }).errcode;
        if (typeof code === "number" && (code & 0xff) === 5) {
          throw Object.assign(
            new Error(
              "Task storage is locked by another writer while validating migration under the settings lock",
              { cause: error },
            ),
            { kind: "lock_timeout" },
          );
        }
        throw error;
      }
    }
    report("checking");
    // SQLite 获取写事务时先处理 WAL；不自行删 sidecar，也不备份或替换主库。
    repaired = checkTasksIndexIntegrity(db);
    db.exec("COMMIT");
  } finally {
    // 关闭未提交事务会回滚 REINDEX；close 失败不覆盖首次校验错误。
    try {
      db.close();
    } catch (error) {
      closeFailure = error;
    }
  }
  if (closeFailure) throw closeFailure;
  if (repaired.length)
    log.info("Rebuilt verified task storage secondary indexes", { indexes: repaired });
  return repaired.length > 0;
}

/** 由 Host Worker 调用，SQL 和迁移后修复与旧 Repo 共用，只有获取写锁异步等待。 */
export async function prepareTasksIndexStorage(
  path: string,
  onProgress: StorageProgress,
  integrity: "unchecked" | "wal" | "checked" = "unchecked",
): Promise<void> {
  if (integrity === "wal") await verifyTasksIndexStorageIntegrity(path, onProgress);
  let migration: DatabaseMigrationFacts | undefined;
  let maintenanceStarted = false;
  const report: StorageProgress = (phase, facts) => {
    if (phase === "maintaining") maintenanceStarted = true;
    if (facts) migration = { ...facts };
    onProgress(phase, facts ? { ...facts } : undefined);
  };
  try {
    await prepareTasksIndex(path, report);
  } catch (error) {
    // 原生损坏错误也是证据。进入维护后可能已有写入，不能只看迁移账本便重放启动。
    if (
      integrity !== "unchecked" ||
      maintenanceStarted ||
      migration?.executedCount ||
      !isNativeTasksStorageCorruption(error)
    )
      throw error;
    if (!(await verifyTasksIndexStorageIntegrity(path, (phase) => report(phase, migration))))
      throw error;
    await prepareTasksIndex(path, report);
  }
}

async function prepareTasksIndex(path: string, onProgress: StorageProgress): Promise<void> {
  // 回调拿到的是当时事实，不共享后续执行会继续递增的内部对象。
  const report = (phase: TasksStoragePhase, migration?: DatabaseMigrationFacts) =>
    onProgress(phase, migration ? { ...migration } : undefined);
  report("checking");
  await mkdir(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  let failed = false;
  let failure: unknown;
  let migration: DatabaseMigrationFacts | undefined;
  try {
    db.exec("PRAGMA busy_timeout = 25");
    db.exec("PRAGMA foreign_keys = ON");
    const deadline = Date.now() + LOCK_WAIT_MS;
    const acquire = async (operation: string | (() => void)) => {
      // 预检前后可分别遇锁；确认迁移后的等待需要重新发布可见状态。
      let waiting = false;
      for (;;) {
        try {
          if (typeof operation === "string") db.exec(operation);
          else operation();
          return;
        } catch (error) {
          const code = (error as { errcode?: number }).errcode;
          if (typeof code !== "number" || (code & 0xff) !== 5) throw error;
          if (Date.now() >= deadline)
            throw Object.assign(new Error("Task storage lock wait expired", { cause: error }), {
              kind: "lock_timeout",
            });
          if (!waiting) {
            waiting = true;
            report("waiting_for_lock", migration);
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 100));
        }
      }
    };
    await acquire("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
    await acquire(() => {
      migration = { kind: inspectTasksMigrationKind(db), executedCount: 0, committedCount: 0 };
    });
    report("checking", migration);
    await acquire("BEGIN IMMEDIATE");
    runTasksDatabaseMigrations(db, { transactionOpen: true, migration, onProgress: report });
    // COMMIT 已成功，先发布事实；后续 close 失败不能把已提交误报为未提交。
    report("maintaining", migration);
  } catch (error) {
    failed = true;
    failure = error;
    // 失败事实随原异常交给 Worker，不倒退发布 checking/migrating，也不覆盖首因。
    if (migration && error && typeof error === "object") {
      try {
        Object.assign(error, { startupMigration: { ...migration } });
      } catch {
        /* 不可扩展异常仍保留原错误。 */
      }
    }
  } finally {
    try {
      db.close();
    } catch (error) {
      if (!failed) {
        failed = true;
        failure = error;
      }
    }
  }
  // 统一在收尾之后上抛，避免 finally 的关闭异常覆盖迁移首因，包括 falsy 异常值。
  if (failed) throw failure;
  markTasksStorageMigrated(path);
  const repos = [
    new TaskIndexRepo(path, LOCK_WAIT_MS),
    new AutomationRepo(path, LOCK_WAIT_MS),
    new OffPeakTaskRepo(path, LOCK_WAIT_MS),
  ];
  let preparationFailed = false;
  let preparationFailure: unknown;
  try {
    // 这些是原本就在初始化时执行的修复，不创建新的迁移或改变已有事务边界。
    for (const repo of repos) await repo.ensureReady();
  } catch (error) {
    preparationFailed = true;
    preparationFailure = error;
  } finally {
    for (const repo of repos) {
      try {
        repo.close({ throwOnError: true });
      } catch (error) {
        if (!preparationFailed) {
          preparationFailed = true;
          preparationFailure = error;
        }
      }
    }
  }
  if (preparationFailed) throw preparationFailure;
  markTasksStoragePrepared(path);
  report("ready", migration);
}
