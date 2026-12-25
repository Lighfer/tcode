import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import type { ProviderProvisioningEnvelope } from "@tcode/shared";
import { createProviderConfigRuntime } from "../src/model-provider/providerConfigRuntime.js";
import { createProviderProvisioningTarget } from "../src/model-provider/providerProvisioningTarget.js";
import { createProviderRuntimeFromConfigRuntime } from "../src/model-provider/providerRuntime.js";
import { setDataBaseDir } from "../src/paths.js";
import { createObservableSettingService } from "../src/setting/observableSettingService.js";
import { createSettingService } from "../src/setting/settingService.js";

const selection = { providerId: "qa-personal", modelId: "qa-model" };

function envelope(domain: "zai" | null = null): ProviderProvisioningEnvelope {
  return {
    schemaVersion: 2,
    syncId: "remote-initial-sync",
    personalConfig: {
      providerConfigRules: { providerRules: [] },
      modelConfigRules: { providerModelRules: [], manualProviderModelRules: [] },
      defaultModelSelection: selection,
    },
    accountSettings: {
      providerFamilyDomain: domain,
      providerFamilyConnectionSelections: domain ? { zai: { kind: "start-plan" } } : {},
    },
    credentials: [],
  };
}

/** 复用远端实际设置队列和模型仓库，测试进程只接触临时目录，不访问系统凭据。 */
async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "tcode-remote-settings-"));
  const previousHome = process.env.TCODE_DESKTOP_HOME_DIR;
  process.env.TCODE_DESKTOP_HOME_DIR = home;
  setDataBaseDir(home);
  t.after(async () => {
    setDataBaseDir(null);
    if (previousHome === undefined) delete process.env.TCODE_DESKTOP_HOME_DIR;
    else process.env.TCODE_DESKTOP_HOME_DIR = previousHome;
    await rm(home, { recursive: true, force: true });
  });

  const personalConfigFilePath = join(home, ".tcode/v2/provider_config.json");
  const configRuntime = createProviderConfigRuntime({
    tcodeBuiltinFilePath: fileURLToPath(
      new URL("../../../config/provider/tcode-builtin.json", import.meta.url),
    ),
    personalFilePath: personalConfigFilePath,
    personalPollingIntervalMs: false,
    watch: false,
  });
  const providerRuntime = createProviderRuntimeFromConfigRuntime({ configRuntime });
  t.after(() => providerRuntime.dispose());
  const settings = createObservableSettingService(createSettingService());
  const rejectCredentialAccess = async (): Promise<never> => {
    throw new Error("个人配置同步不应调用官方账号凭据服务");
  };
  const target = createProviderProvisioningTarget({
    settingService: settings,
    providerRuntime,
    personalRepository: configRuntime.personalRepository,
    personalConfigFilePath,
    stateFilePath: join(home, ".tcode/v2/runtime/provider/provisioning.json"),
    credentialService: {
      load: rejectCredentialAccess,
      save: rejectCredentialAccess,
      delete: rejectCredentialAccess,
      inspectStore: rejectCredentialAccess,
      recoverStore: rejectCredentialAccess,
    },
  });
  await providerRuntime.start();
  return {
    target,
    settings,
    repository: configRuntime.personalRepository,
    registry: providerRuntime.registryService,
  };
}

test("全新远端同步个人模型不改写空连接选择，相同请求只提交一次", async (t) => {
  const { target, settings, repository } = await fixture(t);
  const before = await settings.get();
  const writes = t.mock.method(settings, "update");
  const result = await target.apply(envelope());
  assert.equal(result.status, "applied", result.errorMessage);
  assert.deepEqual((await repository.read()).defaultModelSelection, selection);
  assert.equal((await target.apply(envelope())).status, "already-applied");
  assert.equal(writes.mock.callCount(), 0);
  assert.equal(
    (await settings.get()).providerFamilyDomainUpdatedAt,
    before.providerFamilyDomainUpdatedAt,
  );
});

test("远端连接选择从无版本落盘，下一次同步可以清空选择并保留其他设置", async (t) => {
  const { target, settings } = await fixture(t);
  await settings.update({ memoryEnabled: false });
  const first = await target.apply(envelope("zai"));
  assert.equal(first.status, "applied", first.errorMessage);
  const saved = await createSettingService().get();
  assert.equal(saved.providerFamilyDomain, "zai");
  assert.deepEqual(saved.providerFamilyConnectionSelections, { zai: { kind: "start-plan" } });
  assert.ok(saved.providerFamilyDomainUpdatedAt);
  assert.equal((await target.apply({ ...envelope(), syncId: "clear-choice" })).status, "applied");
  const cleared = await createSettingService().get();
  assert.equal(cleared.providerFamilyDomain, undefined);
  assert.deepEqual(cleared.providerFamilyConnectionSelections, {});
  assert.ok(cleared.providerFamilyDomainUpdatedAt! > saved.providerFamilyDomainUpdatedAt);
  assert.equal(cleared.memoryEnabled, false);
});

test("目标端在读写之间改选其他连接时，旧同步不得覆盖新选择或写入个人配置", async (t) => {
  const { target, settings, repository } = await fixture(t);
  const other = createSettingService();
  const update = settings.update.bind(settings);
  t.mock.method(
    settings,
    "update",
    async (...args: Parameters<typeof update>) => {
      await other.update(
        { providerFamilyDomain: "bigmodel", providerFamilyConnectionSelections: {} },
        { providerFamilyDomainUpdatedAt: 0 },
      );
      await update(...args);
    },
    { times: 1 },
  );
  const result = await target.apply(envelope("zai"));
  assert.equal(result.errorCode, "target-write-failed");
  assert.equal(result.status, "failed");
  assert.ok(result.errorMessage?.includes("Account connection settings changed"));
  assert.equal((await other.get()).providerFamilyDomain, "bigmodel");
  assert.equal((await repository.read()).defaultModelSelection, undefined);
});

test("并发窗口先提交同值同版本时，未获写入权的同步不能撤销对方的选择", async (t) => {
  const { target, settings, repository } = await fixture(t);
  const other = createSettingService();
  const update = settings.update.bind(settings);
  let committed: number | undefined;
  t.mock.method(
    settings,
    "update",
    async (...args: Parameters<typeof update>) => {
      // 两个进程从相同旧值出发，在同一毫秒内生成了相同的选择和新版本。
      await other.update(...args);
      committed = (await other.get()).providerFamilyDomainUpdatedAt;
      await update(...args);
    },
    { times: 1 },
  );
  const result = await target.apply(envelope("zai"));
  assert.equal(result.status, "failed");
  assert.equal(result.errorMessage, "Account connection settings changed");
  const saved = await other.get();
  assert.equal(saved.providerFamilyDomain, "zai");
  assert.ok(committed);
  assert.equal(saved.providerFamilyDomainUpdatedAt, committed);
  assert.equal((await repository.read()).defaultModelSelection, undefined);
});

for (const reselect of [false, true]) {
  test(
    reselect
      ? "同步失败后保留其他窗口同值重选的更新版本"
      : "刷新模型失败时回滚本次连接选择和个人配置，并允许原请求重试",
    async (t) => {
      const { target, settings, repository, registry } = await fixture(t);
      const refresh = registry.refresh.bind(registry);
      let newerVersion: number | undefined;
      t.mock.method(registry, "refresh", async (reason?: string) => {
        if (reason !== "provider-provisioning") return refresh(reason);
        if (reselect) {
          const other = createSettingService();
          const current = await other.get();
          assert.equal(current.providerFamilyDomain, "zai");
          const fields = {
            providerFamilyDomain: current.providerFamilyDomain,
            providerFamilyConnectionSelections: current.providerFamilyConnectionSelections,
          };
          await other.update(fields, {
            ...fields,
            providerFamilyDomainUpdatedAt: current.providerFamilyDomainUpdatedAt,
          });
          newerVersion = (await other.get()).providerFamilyDomainUpdatedAt;
        }
        throw new Error("测试模型刷新失败");
      });
      const result = await target.apply(envelope("zai"));
      assert.ok(result.errorMessage?.includes("测试模型刷新失败"), result.errorMessage);
      assert.equal(result.status, reselect ? "rollback_failed" : "failed");
      assert.equal(result.rolledBack, !reselect);
      const saved = await settings.get();
      assert.equal((await repository.read()).defaultModelSelection, undefined);
      if (reselect) {
        assert.equal(saved.providerFamilyDomain, "zai");
        assert.ok(newerVersion);
        assert.equal(saved.providerFamilyDomainUpdatedAt, newerVersion);
      } else {
        assert.equal(saved.providerFamilyDomain, undefined);
        assert.deepEqual(saved.providerFamilyConnectionSelections, {});
        assert.ok(saved.providerFamilyDomainUpdatedAt);
        t.mock.restoreAll();
        assert.equal((await target.apply(envelope("zai"))).status, "applied");
      }
    },
  );
}
