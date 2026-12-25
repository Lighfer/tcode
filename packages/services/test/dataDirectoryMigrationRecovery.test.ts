import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  appendFile,
  link,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { DATA_BASE_DIR_MIGRATION_SYMLINK_ERROR_CODE } from "@tcode/shared";
import { copyDataDirectory, verifyDataDirectoryMigrationOnStartup } from "../src/paths.js";
import {
  inspectFile,
  identity,
  reconcileRecoveryGroup,
  type RecoveryGroup,
} from "../src/project-storage/task-index-file-recovery.js";
import {
  copyVerifiedMigrationFile,
  walkMigrationSource,
} from "../src/project-storage/migration-source-walk.js";

const { DatabaseSync } = createRequire(import.meta.url)(
  "node:sqlite",
) as typeof import("node:sqlite");

const RECEIPT_NAME = ".data-directory-migration.jsonl";

async function withTempDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "tcode-data-migration-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function createSourceDatabase(path: string, value: string): void {
  const db = new DatabaseSync(path);
  try {
    db.exec(
      "PRAGMA journal_mode = DELETE; CREATE TABLE items(id INTEGER PRIMARY KEY, value TEXT);",
    );
    db.prepare("INSERT INTO items(id, value) VALUES (1, ?)").run(value);
  } finally {
    db.close();
  }
}

function readDatabaseValue(path: string): string {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return (db.prepare("SELECT value FROM items WHERE id = 1").get() as { value: string }).value;
  } finally {
    db.close();
  }
}

async function createMigrationFixture(root: string): Promise<{
  home: string;
  oldBase: string;
  newBase: string;
  bootstrap: string;
  sourceDir: string;
  targetDir: string;
}> {
  const home = join(root, "home");
  const bootstrap = join(home, ".tcode", "v2", "setting.json");
  const sourceDir = dirname(bootstrap);
  const oldBase = home;
  const newBase = join(root, "newdata");
  const targetDir = join(newBase, ".tcode", "v2");
  await mkdir(join(sourceDir, "notes"), { recursive: true });
  await writeFile(bootstrap, "{}", "utf8");
  await writeFile(join(sourceDir, "setting.json"), '{"theme":"dark"}', "utf8");
  await writeFile(join(sourceDir, "notes", "数据 文件.txt"), "迁移内容-中文", "utf8");
  await writeFile(join(sourceDir, "notes", "binary.bin"), Buffer.from([0, 1, 2, 255]));
  createSourceDatabase(join(sourceDir, "tasks-index.sqlite"), "源目录记录");
  return { home, oldBase, newBase, bootstrap, sourceDir, targetDir };
}

async function writeSelection(
  bootstrap: string,
  dataBaseDir: string,
  selectionId: string | undefined,
): Promise<void> {
  await writeFile(
    bootstrap,
    JSON.stringify({
      dataBaseDir,
      ...(selectionId ? { dataDirectorySelectionId: selectionId } : {}),
    }),
    "utf8",
  );
}

test("数据目录迁移：复制业务文件、排除设置与收据并提交 SQLite 快照", async () => {
  await withTempDirectory(async (root) => {
    const fixture = await createMigrationFixture(root);
    let prepareCalled = false;
    let committedSelectionId: string | undefined;

    await copyDataDirectory(fixture.oldBase, fixture.newBase, {
      bootstrapSettingsFile: fixture.bootstrap,
      prepareCommit: async () => {
        prepareCalled = true;
      },
      commit: async (selectionId) => {
        committedSelectionId = selectionId;
        await writeSelection(fixture.bootstrap, fixture.newBase, selectionId);
      },
    });

    assert.equal(prepareCalled, true);
    assert.match(committedSelectionId ?? "", /^[0-9a-f-]{36}$/u);
    assert.equal(
      await readFile(join(fixture.targetDir, "notes", "数据 文件.txt"), "utf8"),
      "迁移内容-中文",
    );
    assert.deepEqual(
      await readFile(join(fixture.targetDir, "notes", "binary.bin")),
      Buffer.from([0, 1, 2, 255]),
    );
    await assert.rejects(readFile(join(fixture.targetDir, "setting.json"), "utf8"));
    await assert.rejects(readFile(join(fixture.targetDir, RECEIPT_NAME), "utf8"));
    assert.equal(readDatabaseValue(join(fixture.targetDir, "tasks-index.sqlite")), "源目录记录");
    assert.equal(readDatabaseValue(join(fixture.sourceDir, "tasks-index.sqlite")), "源目录记录");

    const bootstrap = JSON.parse(await readFile(fixture.bootstrap, "utf8")) as {
      dataBaseDir?: string;
      dataDirectorySelectionId?: string;
    };
    assert.equal(bootstrap.dataBaseDir, fixture.newBase);
    assert.equal(bootstrap.dataDirectorySelectionId, committedSelectionId);

    let checked = false;
    await verifyDataDirectoryMigrationOnStartup(fixture.newBase, fixture.bootstrap, () => {
      checked = true;
    });
    assert.equal(checked, false, "提交后已清理收据，启动核验不需要再次检查");
  });
});

test("数据目录迁移：源目录包含符号链接/联接时预检拒绝且不提交", async () => {
  await withTempDirectory(async (root) => {
    const fixture = await createMigrationFixture(root);
    const external = join(root, "external");
    await mkdir(external, { recursive: true });
    await writeFile(join(external, "secret.txt"), "外部内容", "utf8");
    const linkPath = join(fixture.sourceDir, "linked-dir");
    try {
      await symlink(external, linkPath, "junction").catch(() => symlink(external, linkPath, "dir"));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EPERM" || code === "EACCES" || code === "EINVAL") return;
      throw error;
    }

    let committed = false;
    await assert.rejects(
      copyDataDirectory(fixture.oldBase, fixture.newBase, {
        bootstrapSettingsFile: fixture.bootstrap,
        prepareCommit: async () => {},
        commit: async () => {
          committed = true;
        },
      }),
      (error: Error & { code?: string }) => {
        assert.equal(error.code, DATA_BASE_DIR_MIGRATION_SYMLINK_ERROR_CODE);
        return true;
      },
    );
    assert.equal(committed, false);
    await assert.rejects(readFile(join(fixture.targetDir, "notes", "数据 文件.txt"), "utf8"));

    await assert.rejects(
      walkMigrationSource(
        fixture.sourceDir,
        () => false,
        () => true,
      ),
      (error: Error & { code?: string }) => {
        assert.equal(error.code, DATA_BASE_DIR_MIGRATION_SYMLINK_ERROR_CODE);
        return true;
      },
    );
  });
});

test("数据目录迁移：复制入口拒绝无法建立稳定身份的 inode=0 源文件", async () => {
  await withTempDirectory(async (root) => {
    const source = join(root, "source.txt");
    const destination = join(root, "destination.txt");
    await writeFile(source, "迁移源内容", "utf8");
    const sourceInfo = await inspectFile(source);
    assert.ok(sourceInfo);
    const target = await open(destination, "w+");
    try {
      await assert.rejects(
        copyVerifiedMigrationFile(
          source,
          destination,
          { ...sourceInfo, ino: 0n } as typeof sourceInfo,
          target,
        ),
        /Cannot establish source file identity/u,
      );
    } finally {
      await target.close();
    }
    assert.equal(await readFile(destination, "utf8"), "");
  });
});

test("数据目录迁移：prepareCommit 中断留下的未完成收据可在重试时安全清理并继续", async () => {
  await withTempDirectory(async (root) => {
    const fixture = await createMigrationFixture(root);
    await assert.rejects(
      copyDataDirectory(fixture.oldBase, fixture.newBase, {
        bootstrapSettingsFile: fixture.bootstrap,
        prepareCommit: async () => {
          throw new Error("注入的中断故障");
        },
        commit: async () => {
          throw new Error("中断时不应提交");
        },
      }),
      /注入的中断故障/u,
    );

    const receiptPath = join(fixture.targetDir, RECEIPT_NAME);
    const firstReceipt = await readFile(receiptPath, "utf8");
    assert.match(firstReceipt, /"event":"begin"/u);
    assert.match(firstReceipt, /"event":"seal"/u);
    assert.doesNotMatch(firstReceipt, /"event":"complete"/u);

    let committedSelectionId: string | undefined;
    await copyDataDirectory(fixture.oldBase, fixture.newBase, {
      bootstrapSettingsFile: fixture.bootstrap,
      prepareCommit: async () => {},
      commit: async (selectionId) => {
        committedSelectionId = selectionId;
        await writeSelection(fixture.bootstrap, fixture.newBase, selectionId);
      },
    });
    assert.ok(committedSelectionId);
    assert.equal(readDatabaseValue(join(fixture.targetDir, "tasks-index.sqlite")), "源目录记录");
    await assert.rejects(readFile(receiptPath, "utf8"));
    await assert.rejects(readFile(join(fixture.targetDir, "notes", "data-missing.txt"), "utf8"));
  });
});

test("数据目录迁移：项目记忆中断重试只重建本次副本，保留目标已有文件和其他 CLI 数据", async () => {
  await withTempDirectory(async (root) => {
    const { oldBase, newBase, bootstrap, sourceDir, targetDir } =
      await createMigrationFixture(root);
    const cli = join(dirname(sourceDir), "cli");
    const destination = join(dirname(targetDir), "cli");
    const memory = join("memories", "projects", "work-0123456789abcdef", "memory");
    const original = join(cli, memory, "MEMORY.md");
    const copy = join(destination, memory, "MEMORY.md");
    const existing = join(destination, memory, "notes.md");
    await mkdir(dirname(original), { recursive: true });
    await mkdir(dirname(copy), { recursive: true });
    await writeFile(original, "首次内容");
    await writeFile(join(cli, memory, "notes.md"), "源笔记");
    await writeFile(existing, "目标笔记");
    await mkdir(join(cli, "plugins"));
    await writeFile(join(cli, "plugins", "known_marketplaces.json"), '{"marketplaces":[]}');
    const commits: string[] = [];
    const options = {
      bootstrapSettingsFile: bootstrap,
      commit: async (id?: string) => {
        assert.ok(id);
        commits.push(id);
        await writeSelection(bootstrap, newBase, id);
      },
    };
    await assert.rejects(
      copyDataDirectory(oldBase, newBase, {
        ...options,
        prepareCommit: async () => {
          throw new Error("中断记忆迁移");
        },
      }),
      /中断记忆迁移/u,
    );
    assert.deepEqual(commits, []);
    assert.equal(await readFile(copy, "utf8"), "首次内容");
    await writeFile(original, "重试前更新");
    await copyDataDirectory(oldBase, newBase, { ...options, prepareCommit: async () => {} });
    assert.equal(commits.length, 1);
    assert.equal(await readFile(copy, "utf8"), "重试前更新");
    assert.equal(await readFile(original, "utf8"), "重试前更新");
    assert.equal(await readFile(existing, "utf8"), "目标笔记");
    assert.equal(await readFile(join(cli, memory, "notes.md"), "utf8"), "源笔记");
    await assert.rejects(readFile(join(destination, "plugins", "known_marketplaces.json")), {
      code: "ENOENT",
    });
  });
});

test("数据目录迁移：源和目标的项目记忆目录联接都必须拒绝，不能指向外部目录", async () => {
  for (const side of ["source", "target"]) {
    await withTempDirectory(async (root) => {
      const { oldBase, newBase, bootstrap, sourceDir, targetDir } =
        await createMigrationFixture(root);
      const source = join(dirname(sourceDir), "cli", "memories");
      const linked = side === "source" ? source : join(dirname(targetDir), "cli", "memories");
      const outside = join(root, "outside");
      await mkdir(join(outside, "projects"), { recursive: true });
      await mkdir(dirname(linked), { recursive: true });
      await symlink(outside, linked, process.platform === "win32" ? "junction" : "dir");
      if (side === "target") await mkdir(join(source, "projects"), { recursive: true });
      await writeFile(join(source, "projects", "source.md"), "原文");
      await assert.rejects(
        copyDataDirectory(oldBase, newBase, {
          bootstrapSettingsFile: bootstrap,
          prepareCommit: async () => assert.fail("不得进入提交阶段"),
          commit: async () => assert.fail("不得切换目录"),
        }),
        side === "source"
          ? { code: DATA_BASE_DIR_MIGRATION_SYMLINK_ERROR_CODE }
          : { kind: "open_failed", message: `Invalid migration directory: ${linked}` },
      );
      if (side === "target")
        await assert.rejects(readFile(join(outside, "projects", "source.md")), { code: "ENOENT" });
      assert.equal(await readFile(bootstrap, "utf8"), '{"theme":"dark"}');
    });
  }
});

test("数据目录迁移：目标 v2 联接到源目录时不能把两份项目记忆误判为同一位置", async () => {
  await withTempDirectory(async (root) => {
    const { oldBase, newBase, bootstrap, sourceDir, targetDir } =
      await createMigrationFixture(root);
    await mkdir(dirname(targetDir), { recursive: true });
    await symlink(sourceDir, targetDir, process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(
      copyDataDirectory(oldBase, newBase, {
        bootstrapSettingsFile: bootstrap,
        prepareCommit: async () => assert.fail("不得进入提交阶段"),
        commit: async () => assert.fail("不得切换目录"),
      }),
      { kind: "open_failed", message: "Migration target v2 is a symbolic link" },
    );
    assert.equal(await readFile(bootstrap, "utf8"), '{"theme":"dark"}');
  });
});

test("数据目录迁移：收据尾部截断时拒绝推进且不提交", async () => {
  await withTempDirectory(async (root) => {
    const fixture = await createMigrationFixture(root);
    await assert.rejects(
      copyDataDirectory(fixture.oldBase, fixture.newBase, {
        bootstrapSettingsFile: fixture.bootstrap,
        prepareCommit: async () => {
          throw new Error("先留下有效未完成收据");
        },
        commit: async () => {},
      }),
      /先留下有效未完成收据/u,
    );

    const receiptPath = join(fixture.targetDir, RECEIPT_NAME);
    const receipt = await readFile(receiptPath, "utf8");
    await writeFile(receiptPath, receipt.slice(0, -5), "utf8");
    let committed = false;
    await assert.rejects(
      copyDataDirectory(fixture.oldBase, fixture.newBase, {
        bootstrapSettingsFile: fixture.bootstrap,
        prepareCommit: async () => {},
        commit: async () => {
          committed = true;
        },
      }),
      (error: Error & { kind?: string }) => {
        assert.equal(error.kind, "open_failed");
        return true;
      },
    );
    assert.equal(committed, false);
    assert.equal(await readFile(receiptPath, "utf8"), receipt.slice(0, -5));
  });
});

test("数据目录迁移：提交后中断可由启动核验确认目标库身份并清理收据", async () => {
  await withTempDirectory(async (root) => {
    const fixture = await createMigrationFixture(root);
    await assert.rejects(
      copyDataDirectory(fixture.oldBase, fixture.newBase, {
        bootstrapSettingsFile: fixture.bootstrap,
        prepareCommit: async () => {},
        commit: async (selectionId) => {
          // 模拟设置文件已原子提交、进程在清理收据前崩溃。
          await writeSelection(fixture.bootstrap, fixture.newBase, selectionId);
          throw new Error("注入的提交后中断");
        },
      }),
      /注入的提交后中断/u,
    );

    const receiptPath = join(fixture.targetDir, RECEIPT_NAME);
    assert.match(await readFile(receiptPath, "utf8"), /"event":"complete"/u);
    let checks = 0;
    await verifyDataDirectoryMigrationOnStartup(fixture.newBase, fixture.bootstrap, () => {
      checks += 1;
    });
    assert.equal(checks, 1);
    await assert.rejects(readFile(receiptPath, "utf8"));
    assert.equal(readDatabaseValue(join(fixture.targetDir, "tasks-index.sqlite")), "源目录记录");
  });
});

test("数据目录迁移：目标库损坏必须显式确认，确认凭据过期后拒绝且可重新确认完成", async () => {
  await withTempDirectory(async (root) => {
    const fixture = await createMigrationFixture(root);
    await mkdir(fixture.targetDir, { recursive: true });
    const corruptPath = join(fixture.targetDir, "tasks-index.sqlite");
    await writeFile(corruptPath, "not a sqlite database file", "utf8");
    let committed = false;

    let firstError: unknown;
    try {
      await copyDataDirectory(fixture.oldBase, fixture.newBase, {
        bootstrapSettingsFile: fixture.bootstrap,
        prepareCommit: async () => {},
        commit: async () => {
          committed = true;
        },
      });
      assert.fail("损坏目标库未确认时必须拒绝迁移");
    } catch (error) {
      firstError = error;
    }
    assert.equal(firstError instanceof Error, true);
    assert.equal((firstError as Error).name, "Error");
    assert.match((firstError as Error).message, /failed SQLite verification/u);
    assert.equal(committed, false);
    assert.equal(await readFile(corruptPath, "utf8"), "not a sqlite database file");

    await appendFile(corruptPath, "changed", "utf8");
    await assert.rejects(
      copyDataDirectory(fixture.oldBase, fixture.newBase, {
        bootstrapSettingsFile: fixture.bootstrap,
        prepareCommit: async () => {},
        commit: async () => {
          committed = true;
        },
        confirmedTarget: firstError as never,
      }),
      /changed while awaiting confirmation/u,
    );
    assert.equal(committed, false);

    let freshError: unknown;
    try {
      await copyDataDirectory(fixture.oldBase, fixture.newBase, {
        bootstrapSettingsFile: fixture.bootstrap,
        prepareCommit: async () => {},
        commit: async () => {},
      });
    } catch (error) {
      freshError = error;
    }
    assert.ok(freshError, "修改损坏文件后需要重新取得确认凭据");
    await copyDataDirectory(fixture.oldBase, fixture.newBase, {
      bootstrapSettingsFile: fixture.bootstrap,
      prepareCommit: async () => {},
      commit: async (selectionId) => {
        committed = true;
        await writeSelection(fixture.bootstrap, fixture.newBase, selectionId);
      },
      confirmedTarget: freshError as never,
    });
    assert.equal(committed, true);
    assert.equal(readDatabaseValue(join(fixture.targetDir, "tasks-index.sqlite")), "源目录记录");
  });
});

test("迁移文件流式复制：目标哈希不一致与来源身份变化都会拒绝", async () => {
  await withTempDirectory(async (root) => {
    const from = join(root, "source.bin");
    const other = join(root, "other.bin");
    await writeFile(from, "真实迁移内容");
    await writeFile(other, "真实迁移内容");

    const sourceInfo = (await inspectFile(from))!;
    const to = join(root, "copied.bin");
    const tamperingHandle = {
      writeFile: async (bytes: Uint8Array) => {
        await appendFile(to, Buffer.concat([Buffer.from(bytes), Buffer.from("tampered")]));
      },
    };
    await assert.rejects(
      copyVerifiedMigrationFile(from, to, sourceInfo, tamperingHandle as never),
      /Copied file does not match the source stream/u,
    );

    const otherInfo = (await inspectFile(other))!;
    assert.notEqual(identity(otherInfo), identity(sourceInfo));
    const to2 = join(root, "copied-2.bin");
    const realHandle = await import("node:fs/promises").then((fs) => fs.open(to2, "w"));
    try {
      await assert.rejects(
        copyVerifiedMigrationFile(other, to2, sourceInfo, realHandle),
        (error: Error) => {
          assert.match(error.message, /Source file was replaced while opening/u);
          return true;
        },
      );
    } finally {
      await realHandle.close();
    }
  });
});

test("任务库恢复：硬链接双名只补删原路径，不同文件身份时保持原状并拒绝", async () => {
  await withTempDirectory(async (root) => {
    const target = join(root, "target");
    const recovery = join(root, "recovery");
    await mkdir(target, { recursive: true });
    await mkdir(recovery, { recursive: true });
    const targetFile = join(target, "tasks-index.sqlite");
    const archivedFile = join(recovery, "tasks-index.sqlite");
    await writeFile(targetFile, "recoverable database bytes");
    await link(targetFile, archivedFile);

    const fileInfo = (await inspectFile(targetFile))!;
    const digest = createHash("sha256").update("recoverable database bytes").digest("hex");
    const files: RecoveryGroup = [{ identity: identity(fileInfo), digest }, null, null, null];
    await reconcileRecoveryGroup(target, recovery, files);
    await assert.rejects(readFile(targetFile));
    assert.equal(await readFile(archivedFile, "utf8"), "recoverable database bytes");
    assert.equal((await inspectFile(archivedFile))?.nlink, 1n);

    const separateTarget = join(root, "separate-target");
    const separateRecovery = join(root, "separate-recovery");
    await mkdir(separateTarget, { recursive: true });
    await mkdir(separateRecovery, { recursive: true });
    const separateTargetFile = join(separateTarget, "tasks-index.sqlite");
    const separateArchivedFile = join(separateRecovery, "tasks-index.sqlite");
    await writeFile(separateTargetFile, "same bytes");
    await writeFile(separateArchivedFile, "same bytes");
    const separateInfo = (await inspectFile(separateTargetFile))!;
    const separateFiles: RecoveryGroup = [
      { identity: identity(separateInfo), digest },
      null,
      null,
      null,
    ];
    await assert.rejects(
      reconcileRecoveryGroup(separateTarget, separateRecovery, separateFiles),
      /Cannot establish recovery ownership/u,
    );
    assert.equal(await readFile(separateTargetFile, "utf8"), "same bytes");
    assert.equal(await readFile(separateArchivedFile, "utf8"), "same bytes");
  });
});
