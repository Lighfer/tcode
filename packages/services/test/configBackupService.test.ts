import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { ModelConfigRules, ProviderConfigMap } from "@tcode/provider";
import {
  appSettingsSchema,
  CONFIG_BACKUP_PAYLOAD_KIND,
  CONFIG_BACKUP_WEBDAV_EXISTS_ERROR_CODE,
} from "@tcode/shared";
import {
  NodePersonalProviderConfigRepository,
  type PersonalProviderConfigRepository,
  UnsupportedProviderConfigVersionError,
} from "@tcode/provider-node";
import type { ProviderConfigLayerSnapshot } from "@tcode/provider";
import type { ISettingService } from "../src/setting/setting.js";
import { createSettingService } from "../src/setting/settingService.js";
import { setDataBaseDir } from "../src/paths.js";
import { createConfigBackupService } from "../src/config-backup/configBackupService.js";
import { pickPortableSettings } from "../src/config-backup/portableSettings.js";
import {
  decryptConfigBackupPayload,
  encryptConfigBackupPayload,
  parseConfigBackupEnvelope,
} from "../src/config-backup/configBackupCipher.js";

function createSnapshot(): ProviderConfigLayerSnapshot {
  return {
    revision: "1",
    providers: ProviderConfigMap.empty(),
    models: ModelConfigRules.empty(),
  };
}

function createSettingStub(initial: Record<string, unknown>) {
  let current = appSettingsSchema.parse(initial);
  const service = {
    async get() {
      return current;
    },
    async update(patch: Record<string, unknown>) {
      current = appSettingsSchema.parse({ ...current, ...patch });
    },
  } as unknown as ISettingService;
  return {
    service,
    get current() {
      return current;
    },
  };
}

function createRepositoryStub() {
  let snapshot = createSnapshot();
  const repository = {
    async read() {
      return snapshot;
    },
    async update(transform: (current: ProviderConfigLayerSnapshot) => ProviderConfigLayerSnapshot) {
      snapshot = {
        ...transform(snapshot),
        revision: String(Number(snapshot.revision) + 1),
      };
      return snapshot;
    },
  } as unknown as PersonalProviderConfigRepository;
  return {
    repository,
    get snapshot() {
      return snapshot;
    },
  };
}

/** 测试真实导入路径时，设置和供应商文件都落在同一个临时用户目录中。 */
async function createBackupFixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "tcode-import-backup-"));
  const previous = process.env.TCODE_DESKTOP_HOME_DIR;
  process.env.TCODE_DESKTOP_HOME_DIR = home;
  setDataBaseDir(home);
  const personalRepository = new NodePersonalProviderConfigRepository({
    filePath: join(home, ".tcode/v2/provider_config.json"),
    pollingIntervalMs: false,
  });
  t.after(async () => {
    personalRepository.dispose();
    if (previous === undefined) delete process.env.TCODE_DESKTOP_HOME_DIR;
    else process.env.TCODE_DESKTOP_HOME_DIR = previous;
    setDataBaseDir(null);
    await rm(home, { recursive: true, force: true });
  });
  const settingService = createSettingService();
  const service = createConfigBackupService({ settingService, personalRepository });
  return { home, settingService, personalRepository, service, passphrase: randomUUID() };
}

test("本机文件备份可以恢复连接选择和个人模型，保留本机最近项目与较新的操作版本", async (t) => {
  const { home, settingService, personalRepository, service, passphrase } =
    await createBackupFixture(t);
  const choice = {
    providerFamilyDomain: "zai",
    providerFamilyConnectionSelections: { zai: { kind: "start-plan" } },
  } as const;
  const model = { providerId: "custom-local", modelId: "local-model" };
  await settingService.update(
    { ...choice, memoryEnabled: false },
    { providerFamilyDomainUpdatedAt: 0 },
  );
  await personalRepository.update((current) => ({ ...current, defaultModelSelection: model }));
  const { bytesBase64 } = await service.exportEncryptedBackup(passphrase);
  const file = join(home, "qa-backup.json");
  await writeFile(file, Buffer.from(bytesBase64, "base64"));
  const original = await settingService.get();
  await settingService.update(
    {
      providerFamilyDomain: "bigmodel",
      providerFamilyConnectionSelections: {},
      memoryEnabled: true,
      recentProjects: [home],
    },
    { ...choice, providerFamilyDomainUpdatedAt: original.providerFamilyDomainUpdatedAt },
  );
  await personalRepository.update((current) => ({ ...current, defaultModelSelection: undefined }));
  const before = await settingService.get();
  const result = await service.importFromLocalPath(passphrase, file);
  assert.equal(result.restoredProviders, true);
  const restored = await createSettingService().get();
  assert.equal(restored.providerFamilyDomain, choice.providerFamilyDomain);
  assert.deepEqual(
    restored.providerFamilyConnectionSelections,
    choice.providerFamilyConnectionSelections,
  );
  assert.ok(restored.providerFamilyDomainUpdatedAt! > before.providerFamilyDomainUpdatedAt!);
  assert.equal(restored.memoryEnabled, false);
  assert.deepEqual(restored.recentProjects, [home]);
  assert.deepEqual((await personalRepository.read()).defaultModelSelection, model);
});

test("默认空连接选择的备份在全新设置上也可导入", async (t) => {
  const { settingService, service, passphrase } = await createBackupFixture(t);
  await settingService.update({ memoryEnabled: false });
  const { bytesBase64 } = await service.exportEncryptedBackup(passphrase);
  await settingService.update({ memoryEnabled: true });
  const result = await service.importEncryptedBackup(passphrase, bytesBase64);
  assert.equal(result.restoredSettings, true);
  assert.equal((await settingService.get()).memoryEnabled, false);
});

test("导入时另一窗口先完成改选，拒绝旧快照且不提交供应商配置", async (t) => {
  const { settingService, personalRepository, service, passphrase } = await createBackupFixture(t);
  const { bytesBase64 } = await service.exportEncryptedBackup(passphrase);
  const other = createSettingService();
  const write = settingService.update.bind(settingService);
  const providers = t.mock.method(personalRepository, "update");
  t.mock.method(settingService, "update", async (...args: Parameters<typeof write>) => {
    await other.update(
      { providerFamilyDomain: "bigmodel", providerFamilyConnectionSelections: {} },
      { providerFamilyDomainUpdatedAt: 0 },
    );
    await write(...args);
  });
  await assert.rejects(service.importEncryptedBackup(passphrase, bytesBase64), {
    message: "Account connection settings changed",
  });
  assert.equal((await other.get()).providerFamilyDomain, "bigmodel");
  assert.equal(providers.mock.callCount(), 0);
});

test("通过 WebDAV 导入没有连接选择的旧包时只恢复包内设置", async (t) => {
  const { settingService, personalRepository, passphrase } = await createBackupFixture(t);
  const choice = { bigmodel: { kind: "start-plan" } } as const;
  await settingService.update(
    { memoryEnabled: true, providerFamilyConnectionSelections: choice },
    { providerFamilyDomainUpdatedAt: 0 },
  );
  const before = await settingService.get();
  const backup = await encryptConfigBackupPayload(
    passphrase,
    JSON.stringify({
      kind: CONFIG_BACKUP_PAYLOAD_KIND,
      exportedAt: new Date().toISOString(),
      settings: { memoryEnabled: false },
      providerConfig: null,
    }),
  );
  const service = createConfigBackupService({
    settingService,
    personalRepository,
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, "GET");
      return { ok: true, status: 200, body: new TextEncoder().encode(JSON.stringify(backup)) };
    },
  });
  const result = await service.downloadFromWebdav(passphrase, {
    url: "https://backup.example.invalid/",
    username: "fixture",
    password: randomUUID(),
  });
  assert.equal(result.restoredProviders, false);
  const restored = await settingService.get();
  assert.equal(restored.memoryEnabled, false);
  assert.deepEqual(restored.providerFamilyConnectionSelections, choice);
  assert.equal(restored.providerFamilyDomainUpdatedAt, before.providerFamilyDomainUpdatedAt);
});

test("供应商配置版本不兼容时不能提前覆盖本机设置", async (t) => {
  const { settingService, service, passphrase } = await createBackupFixture(t);
  await settingService.update({ memoryEnabled: false });
  const backup = await encryptConfigBackupPayload(
    passphrase,
    JSON.stringify({
      kind: CONFIG_BACKUP_PAYLOAD_KIND,
      exportedAt: new Date().toISOString(),
      settings: { memoryEnabled: true },
      providerConfig: { schemaVersion: 2, config: {} },
    }),
  );
  await assert.rejects(
    service.importEncryptedBackup(
      passphrase,
      Buffer.from(JSON.stringify(backup)).toString("base64"),
    ),
    UnsupportedProviderConfigVersionError,
  );
  assert.equal((await settingService.get()).memoryEnabled, false);
});

test("可迁移字段不含本机路径和会话", () => {
  const portable = pickPortableSettings(
    appSettingsSchema.parse({
      locale: "en-US",
      memoryEnabled: true,
      dataBaseDir: "/Users/me",
      recentProjects: ["/tmp/project"],
      lastWorkspaceSession: [],
    }),
  );
  assert.equal(portable.locale, "en-US");
  assert.equal(portable.memoryEnabled, true);
  assert.equal("dataBaseDir" in portable, false);
  assert.equal("recentProjects" in portable, false);
  assert.equal("lastWorkspaceSession" in portable, false);
});

test("加密包用同一口令可解密", async () => {
  const envelope = await encryptConfigBackupPayload("secret-pass", '{"ok":true}');
  const plaintext = await decryptConfigBackupPayload("secret-pass", envelope);
  assert.equal(plaintext, '{"ok":true}');
});

test("错误口令不能解密", async () => {
  const envelope = await encryptConfigBackupPayload("secret-pass", '{"ok":true}');
  await assert.rejects(() => decryptConfigBackupPayload("wrong-pass", envelope));
});

test("导出再导入恢复可迁移设置并保留本机路径", async () => {
  const sourceSettings = createSettingStub({
    locale: "en-US",
    memoryEnabled: true,
    dataBaseDir: "/source-home",
  });
  const source = createConfigBackupService({
    settingService: sourceSettings.service,
    personalRepository: createRepositoryStub().repository,
  });
  const exported = await source.exportEncryptedBackup("secret-pass");

  const targetSettings = createSettingStub({
    locale: "zh-CN",
    memoryEnabled: false,
    dataBaseDir: "/target-home",
  });
  const targetRepo = createRepositoryStub();
  const target = createConfigBackupService({
    settingService: targetSettings.service,
    personalRepository: targetRepo.repository,
  });
  const imported = await target.importEncryptedBackup("secret-pass", exported.bytesBase64);
  assert.equal(imported.restoredSettings, true);
  assert.equal(imported.restoredProviders, true);
  assert.equal(targetSettings.current.locale, "en-US");
  assert.equal(targetSettings.current.memoryEnabled, true);
  assert.equal(targetSettings.current.dataBaseDir, "/target-home");
});

test("WebDAV 未确认覆盖时拒绝已有文件", async () => {
  const settings = createSettingStub({});
  const service = createConfigBackupService({
    settingService: settings.service,
    personalRepository: createRepositoryStub().repository,
    fetchImpl: async (_url, init) => {
      if (init.method === "HEAD") {
        return { status: 200, ok: true, body: new Uint8Array() };
      }
      return { status: 204, ok: true, body: new Uint8Array() };
    },
  });
  await assert.rejects(
    () =>
      service.uploadToWebdav(
        "secret-pass",
        { url: "https://dav.example.com/backup/", username: "u", password: "p" },
        false,
      ),
    (error: unknown) =>
      error instanceof Error &&
      (error as Error & { code?: string }).code === CONFIG_BACKUP_WEBDAV_EXISTS_ERROR_CODE,
  );
});

test("解析未知格式备份包失败", () => {
  assert.throws(() => parseConfigBackupEnvelope("{}"));
});
