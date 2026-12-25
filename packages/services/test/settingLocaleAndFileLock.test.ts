import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  DATA_BASE_DIR_MIGRATION_UNVERIFIED_ERROR_CODE,
  DEFAULT_LOCALE,
  toPersistedSettingsLocaleFields,
} from "@tcode/shared";
import { createGrantsStore } from "../src/extensions/grantsStore.js";
import { createFileService } from "../src/file/fileService.js";
import { setDataBaseDir } from "../src/paths.js";
import { createSettingServiceWithMigrations } from "../src/setting/settingService.js";

async function createTempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tcode-setting-lock-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("settingService 保持 DEFAULT_LOCALE=zh-CN、语言兼容落盘及数据目录切换凭据迁移门禁", async (t) => {
  const homeRoot = await createTempDir(t);
  const baseA = await createTempDir(t);
  const baseB = await createTempDir(t);
  const baseC = await createTempDir(t);
  const prevDesktopHome = process.env.TCODE_DESKTOP_HOME_DIR;
  process.env.TCODE_DESKTOP_HOME_DIR = homeRoot;
  t.after(() => {
    if (prevDesktopHome === undefined) delete process.env.TCODE_DESKTOP_HOME_DIR;
    else process.env.TCODE_DESKTOP_HOME_DIR = prevDesktopHome;
    setDataBaseDir(null);
  });
  setDataBaseDir(baseA);
  await mkdir(join(baseA, ".tcode/v2"), { recursive: true });
  await writeFile(join(baseA, ".tcode/v2/credentials.json"), "{}", "utf8");

  assert.equal(DEFAULT_LOCALE, "zh-CN");
  assert.deepEqual(
    toPersistedSettingsLocaleFields({ locale: "ru-RU", localePreference: "ru-RU" }),
    {
      locale: "en-US",
      uiLocale: "ru-RU",
      localePreference: "en-US",
      uiLocalePreference: "ru-RU",
    },
  );
  assert.deepEqual(
    toPersistedSettingsLocaleFields({ locale: "ja-JP", localePreference: "ja-JP" }),
    {
      locale: "en-US",
      uiLocale: "en-US",
      localePreference: "en-US",
      uiLocalePreference: "en-US",
    },
  );

  const sharedTargets: string[] = [];
  let failShare = true;
  const { service } = createSettingServiceWithMigrations({
    shareCredentialKeyWithDataRoot: async (targetBaseDir) => {
      sharedTargets.push(targetBaseDir);
      if (failShare) throw new Error("keyring share failed");
    },
  });

  const initial = await service.get();
  assert.equal(initial.locale, "zh-CN");

  await service.update({ locale: "ru-RU" });
  const persistedRaw = JSON.parse(
    await readFile(join(homeRoot, ".tcode/v2/setting.json"), "utf8"),
  ) as Record<string, unknown>;
  assert.equal(persistedRaw.locale, "en-US");
  assert.equal(persistedRaw.uiLocale, "ru-RU");
  assert.equal(persistedRaw.localePreference, "en-US");
  assert.equal(persistedRaw.uiLocalePreference, "ru-RU");

  const afterLocale = await service.get();
  assert.equal(afterLocale.locale, "ru-RU");
  assert.equal(afterLocale.localePreference, "ru-RU");

  // 即使通过 RPC 直接传入已屏蔽的 ja-JP，也不会把 ja-JP 落盘，并安全收敛为 en-US。
  await service.update({ locale: "ja-JP" });
  const persistedAfterJaUpdate = JSON.parse(
    await readFile(join(homeRoot, ".tcode/v2/setting.json"), "utf8"),
  ) as Record<string, unknown>;
  assert.equal(persistedAfterJaUpdate.locale, "en-US");
  assert.equal(persistedAfterJaUpdate.uiLocale, "en-US");
  assert.equal(persistedAfterJaUpdate.localePreference, "en-US");
  assert.equal(persistedAfterJaUpdate.uiLocalePreference, "en-US");

  // 模拟升级场景：磁盘历史 setting.json 遗留 ja-JP 与其它用户设置，首次读取自动迁移清理且不丢失设置。
  await writeFile(
    join(homeRoot, ".tcode/v2/setting.json"),
    JSON.stringify({
      ...persistedAfterJaUpdate,
      recentProjects: ["/tmp/kept-project"],
      locale: "en-US",
      localePreference: "en-US",
      uiLocale: "ja-JP",
      uiLocalePreference: "ja-JP",
    }),
    "utf8",
  );
  const migratedFromJa = await service.get();
  assert.deepEqual(migratedFromJa.recentProjects, ["/tmp/kept-project"]);
  assert.equal(migratedFromJa.locale, "en-US");
  assert.equal(migratedFromJa.localePreference, "en-US");
  const diskAfterMigration = JSON.parse(
    await readFile(join(homeRoot, ".tcode/v2/setting.json"), "utf8"),
  ) as Record<string, unknown>;
  assert.equal(diskAfterMigration.uiLocale, "en-US");
  assert.equal(diskAfterMigration.uiLocalePreference, "en-US");
  assert.deepEqual(diskAfterMigration.recentProjects, ["/tmp/kept-project"]);

  // 活动数据根必须与 bootstrap 指针一致，才允许发起下一次数据迁移。
  const settingsFilePath = join(homeRoot, ".tcode/v2/setting.json");
  await writeFile(
    settingsFilePath,
    JSON.stringify({ ...diskAfterMigration, dataBaseDir: baseA }),
    "utf8",
  );
  await assert.rejects(service.updateDataBaseDir(baseB), (error: unknown) => {
    const migrationError = error as Error & { code?: string; cause?: unknown };
    assert.equal(migrationError.code, DATA_BASE_DIR_MIGRATION_UNVERIFIED_ERROR_CODE);
    assert.match(String(migrationError.cause), /keyring share failed/);
    return true;
  });
  assert.equal((await service.get()).dataBaseDir, baseA);

  failShare = false;
  await service.updateDataBaseDir(baseC);
  assert.deepEqual(sharedTargets, [baseB, baseC]);
  assert.equal((await service.get()).dataBaseDir, baseC);
});

test("fileService.writeDesignSourceFile 通过 CAS 与文件锁串行防并发覆盖", async (t) => {
  const dir = await createTempDir(t);
  const htmlFile = join(dir, "index.html");
  await writeFile(htmlFile, "<h1>v1</h1>", "utf8");
  const fileService = createFileService();

  const [first, second] = await Promise.all([
    fileService.writeDesignSourceFile({
      path: htmlFile,
      expectedContent: "<h1>v1</h1>",
      content: "<h1>v2</h1>",
    }),
    fileService.writeDesignSourceFile({
      path: htmlFile,
      expectedContent: "<h1>v1</h1>",
      content: "<h1>v3</h1>",
    }),
  ]);

  assert.equal(Number(first.written) + Number(second.written), 1);
  const finalContent = await readFile(htmlFile, "utf8");
  assert.equal(finalContent, first.written ? "<h1>v2</h1>" : "<h1>v3</h1>");
});

test("createGrantsStore 原子持久化本地扩展授权记录而不涉及任何外部市场", async (t) => {
  const dir = await createTempDir(t);
  const grantsFile = join(dir, "extensions/grants.json");
  await mkdir(join(dir, "extensions"), { recursive: true });
  const store = createGrantsStore({
    filePath: grantsFile,
    logger: {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
  });
  t.after(() => store.dispose());

  store.reconcile({
    plugins: [
      {
        pluginId: "demo.ext",
        name: "Demo",
        version: "1.0.0",
        extension: { state: "ok", grants: ["notifications"] },
      } as never,
    ],
  } as never);
  const granted = await store.grant("demo.ext", ["notifications"]);
  assert.deepEqual(granted, ["notifications"]);
  assert.ok((await readFile(grantsFile, "utf8")).includes("demo.ext"));
  const revoked = await store.revoke("demo.ext");
  assert.deepEqual(revoked, ["notifications"]);
});
