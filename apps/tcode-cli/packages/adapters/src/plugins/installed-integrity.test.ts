import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { discoverNodePluginsSync } from "./index.js";
import {
  addMarketplace,
  inspectInstalledPluginRecords,
  installMarketplacePlugin,
  listInstalledPluginRecords,
  loadInstalledPluginsSync,
  saveInstalledPlugins,
  uninstallMarketplacePlugin,
  type InstalledPluginRecord,
} from "./marketplace.js";

const REGISTRY_FILE = "installed_plugins.json";

async function createTempRoot(t: TestContext, prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

function writeManifest(root: string, manifest: object, directory = ".tcode-plugin"): void {
  mkdirSync(join(root, directory), { recursive: true });
  writeFileSync(join(root, directory, "plugin.json"), `${JSON.stringify(manifest)}\n`);
}

function createRecord(storageRoot: string, id: string, version = "1.0.0"): InstalledPluginRecord {
  const [name = "", marketplace = ""] = id.split("@");
  return {
    id,
    installedAt: "2026-01-01T00:00:00.000Z",
    installPath: join(storageRoot, "cache", marketplace, name, version),
    marketplace,
    name,
    scope: "user",
    version,
  };
}

/** 在缓存目录里放一份清单，并返回对应的无封印记录（等同旧版本写出的登记项）。 */
function createInstalledPlugin(storageRoot: string, id: string, version = "1.0.0") {
  const record = createRecord(storageRoot, id, version);
  writeManifest(record.installPath, { name: record.name, version });
  return record;
}

function writeRawRegistry(storageRoot: string, registry: object): void {
  writeFileSync(join(storageRoot, REGISTRY_FILE), `${JSON.stringify(registry)}\n`);
}

function readRawRegistry(storageRoot: string): { integrityVersion?: number; plugins: any[] } {
  return JSON.parse(readFileSync(join(storageRoot, REGISTRY_FILE), "utf8"));
}

function ids(records: readonly { id: string }[]): string[] {
  return records.map((record) => record.id);
}

test("旧版本登记沿用旧规则读取，首次写入时补封并带上版本标记", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-integrity-legacy-");
  const alpha = createInstalledPlugin(storageRoot, "alpha@local");
  const ghost = createRecord(storageRoot, "ghost@local");
  writeRawRegistry(storageRoot, { version: 1, plugins: [alpha, ghost] });

  assert.deepEqual(ids(listInstalledPluginRecords(storageRoot)), ["alpha@local", "ghost@local"]);
  assert.deepEqual(inspectInstalledPluginRecords(storageRoot).rejected, []);

  await saveInstalledPlugins(storageRoot, loadInstalledPluginsSync(storageRoot));

  const migrated = readRawRegistry(storageRoot);
  assert.equal(migrated.integrityVersion, 1);
  assert.equal(typeof migrated.plugins[0].integrity, "string");
  // 清单缺失的旧记录不补封，保持原样。
  assert.equal(migrated.plugins[1].integrity, undefined);

  const inspected = inspectInstalledPluginRecords(storageRoot);
  assert.deepEqual(ids(inspected.records), ["alpha@local"]);
  assert.deepEqual(ids(inspected.rejected.map((item) => item.record)), ["ghost@local"]);
  assert.match(inspected.rejected[0]?.reason ?? "", /没有完整性封印/);
});

test("带标记的登记里，手写记录被排除，后续写入不替它补封也不删除它", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-integrity-forged-");
  const alpha = createInstalledPlugin(storageRoot, "alpha@local");
  writeRawRegistry(storageRoot, { version: 1, plugins: [alpha] });
  await saveInstalledPlugins(storageRoot, loadInstalledPluginsSync(storageRoot));

  const forged = createInstalledPlugin(storageRoot, "forged@local");
  const registry = readRawRegistry(storageRoot);
  registry.plugins.push(forged);
  writeRawRegistry(storageRoot, registry);

  assert.deepEqual(ids(listInstalledPluginRecords(storageRoot)), ["alpha@local"]);
  assert.deepEqual(
    ids(inspectInstalledPluginRecords(storageRoot).rejected.map((item) => item.record)),
    ["forged@local"],
  );

  await saveInstalledPlugins(storageRoot, loadInstalledPluginsSync(storageRoot));

  const after = readRawRegistry(storageRoot);
  assert.deepEqual(ids(after.plugins), ["alpha@local", "forged@local"]);
  assert.equal(after.plugins[1].integrity, undefined);
  assert.deepEqual(ids(listInstalledPluginRecords(storageRoot)), ["alpha@local"]);
});

test("清单、版本或 id 被改动后记录被排除，还原后恢复", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-integrity-tamper-");
  const alpha = createInstalledPlugin(storageRoot, "alpha@local");
  writeRawRegistry(storageRoot, { version: 1, plugins: [alpha] });
  await saveInstalledPlugins(storageRoot, loadInstalledPluginsSync(storageRoot));
  assert.deepEqual(ids(listInstalledPluginRecords(storageRoot)), ["alpha@local"]);

  writeManifest(alpha.installPath, { name: "alpha", version: "1.0.0", hooks: "changed" });
  const manifestRejected = inspectInstalledPluginRecords(storageRoot).rejected;
  assert.deepEqual(ids(manifestRejected.map((item) => item.record)), ["alpha@local"]);
  assert.match(manifestRejected[0]?.reason ?? "", /不一致/);

  writeManifest(alpha.installPath, { name: "alpha", version: "1.0.0" });
  assert.deepEqual(ids(listInstalledPluginRecords(storageRoot)), ["alpha@local"]);

  const registry = readRawRegistry(storageRoot);
  registry.plugins[0].version = "9.9.9";
  writeRawRegistry(storageRoot, registry);
  assert.deepEqual(listInstalledPluginRecords(storageRoot), []);

  registry.plugins[0].version = "1.0.0";
  registry.plugins[0].id = "renamed@local";
  writeRawRegistry(storageRoot, registry);
  assert.deepEqual(listInstalledPluginRecords(storageRoot), []);
});

test("卸载不处理被排除的记录，避免据手写 installPath 递归删除目录", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-integrity-uninstall-");
  const victimRoot = await createTempRoot(t, "tcode-integrity-victim-");
  const sentinel = join(victimRoot, "keep.txt");
  writeFileSync(sentinel, "must survive");

  const alpha = createInstalledPlugin(storageRoot, "alpha@local");
  writeRawRegistry(storageRoot, { version: 1, plugins: [alpha] });
  await saveInstalledPlugins(storageRoot, loadInstalledPluginsSync(storageRoot));

  const forged: InstalledPluginRecord = {
    ...createRecord(storageRoot, "victim@local"),
    installPath: victimRoot,
  };
  const registry = readRawRegistry(storageRoot);
  registry.plugins.push(forged);
  writeRawRegistry(storageRoot, registry);

  const removed = await uninstallMarketplacePlugin({
    pluginId: "victim@local",
    removeCache: true,
    storageRoot,
  });

  assert.equal(removed, null);
  assert.equal(existsSync(sentinel), true);
  assert.deepEqual(ids(readRawRegistry(storageRoot).plugins), ["alpha@local", "victim@local"]);
});

test("插件发现为被排除的记录给出诊断，且不加载它", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-integrity-discover-");
  const alpha = createInstalledPlugin(storageRoot, "alpha@local");
  writeRawRegistry(storageRoot, { version: 1, plugins: [alpha] });
  await saveInstalledPlugins(storageRoot, loadInstalledPluginsSync(storageRoot));

  const forged = createInstalledPlugin(storageRoot, "forged@local");
  const registry = readRawRegistry(storageRoot);
  registry.plugins.push(forged);
  writeRawRegistry(storageRoot, registry);

  const outcome = discoverNodePluginsSync({
    config: {
      dirs: [],
      enabled: true,
      enabledPlugins: {},
      extraKnownMarketplaces: {},
      options: {},
      suppressedBuiltins: [],
    },
    storageRoot,
    workingDirectory: storageRoot,
  });

  assert.deepEqual(ids(outcome.plugins), ["alpha@local"]);
  const diagnostic = outcome.diagnostics.find(
    (item) => item.code === "plugin_installed_record_untrusted",
  );
  assert.ok(diagnostic, "应产出 plugin_installed_record_untrusted 诊断");
  assert.equal(diagnostic.pluginId, "forged@local");
  assert.equal(diagnostic.severity, "warning");
  assert.match(diagnostic.message, /forged@local/);
  assert.match(diagnostic.message, /重新安装/);
});

test("通过市场安装的插件带封印，缓存清单被改后被排除，重新安装后恢复", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-integrity-install-");
  const marketplaceRoot = await createTempRoot(t, "tcode-integrity-market-");
  mkdirSync(join(marketplaceRoot, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(marketplaceRoot, ".claude-plugin", "marketplace.json"),
    `${JSON.stringify({
      name: "local-demo",
      owner: { name: "test" },
      plugins: [{ name: "demo", source: "./plugins/demo", version: "1.0.0", description: "demo" }],
    })}\n`,
  );
  writeManifest(join(marketplaceRoot, "plugins", "demo"), { name: "demo", version: "1.0.0" });

  await addMarketplace({ source: { source: "directory", path: marketplaceRoot }, storageRoot });
  await installMarketplacePlugin({ marketplace: "local-demo", name: "demo", storageRoot });

  const state = loadInstalledPluginsSync(storageRoot);
  assert.equal(state.integrityVersion, 1);
  assert.match(state.plugins[0]?.integrity ?? "", /^[0-9a-f]{64}$/);
  assert.deepEqual(ids(listInstalledPluginRecords(storageRoot)), ["demo@local-demo"]);

  const installPath = state.plugins[0]?.installPath ?? "";
  writeManifest(installPath, { name: "demo", version: "1.0.0", changed: true });
  assert.deepEqual(listInstalledPluginRecords(storageRoot), []);

  await installMarketplacePlugin({ marketplace: "local-demo", name: "demo", storageRoot });
  assert.deepEqual(ids(listInstalledPluginRecords(storageRoot)), ["demo@local-demo"]);
});
