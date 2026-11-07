import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { TCODE_OFFICIAL_PLUGIN_MARKETPLACE } from "@tcode/contracts";
import {
  addMarketplace,
  installMarketplacePlugin,
  loadInstalledPluginsSync,
  loadKnownMarketplacesSync,
  removeMarketplace,
  saveInstalledPlugins,
  uninstallMarketplacePlugin,
} from "./marketplace.js";

const MARKETPLACE_ID = "local-demo";
const PLUGIN_ID = `demo@${MARKETPLACE_ID}`;

async function createTempRoot(t: TestContext, prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

function writeManifest(root: string, manifest: object): void {
  mkdirSync(join(root, ".tcode-plugin"), { recursive: true });
  writeFileSync(join(root, ".tcode-plugin", "plugin.json"), `${JSON.stringify(manifest)}\n`);
}

/** 目录来源市场里只有一个 demo 插件；改版本后重新添加同一来源，等同用户刷新市场。 */
function writeMarketplace(root: string, version: string): void {
  mkdirSync(join(root, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(root, ".claude-plugin", "marketplace.json"),
    `${JSON.stringify({
      name: MARKETPLACE_ID,
      owner: { name: "test" },
      plugins: [{ name: "demo", source: "./plugins/demo", version, description: "demo" }],
    })}\n`,
  );
  writeManifest(join(root, "plugins", "demo"), { name: "demo", version });
}

async function installVersion(
  storageRoot: string,
  marketplaceRoot: string,
  version: string,
): Promise<void> {
  writeMarketplace(marketplaceRoot, version);
  await addMarketplace({ source: { source: "directory", path: marketplaceRoot }, storageRoot });
  await installMarketplacePlugin({ marketplace: MARKETPLACE_ID, name: "demo", storageRoot });
}

function pluginCacheRoot(storageRoot: string): string {
  return join(storageRoot, "cache", MARKETPLACE_ID, "demo");
}

function visibleVersions(storageRoot: string): string[] {
  return readdirSync(pluginCacheRoot(storageRoot))
    .filter((name) => !name.startsWith("."))
    .sort();
}

/** 已知市场里除内置默认来源外，是否还登记着本测试的目录来源。 */
function isDemoMarketplaceKnown(storageRoot: string): boolean {
  return loadKnownMarketplacesSync(storageRoot).some((record) => record.id === MARKETPLACE_ID);
}

test("连续升级后只保留当前版本与上一版本，原子切换的恢复现场不被回收", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-cache-upgrade-");
  const marketplaceRoot = await createTempRoot(t, "tcode-cache-upgrade-market-");

  await installVersion(storageRoot, marketplaceRoot, "1.0.0");
  await installVersion(storageRoot, marketplaceRoot, "1.0.1");
  assert.deepEqual(visibleVersions(storageRoot), ["1.0.0", "1.0.1"], "上一版本在升级后保留");

  mkdirSync(join(pluginCacheRoot(storageRoot), ".recovery-leftover"));
  await installVersion(storageRoot, marketplaceRoot, "1.0.2");

  assert.deepEqual(visibleVersions(storageRoot), ["1.0.1", "1.0.2"], "更早的 1.0.0 应被回收");
  assert.equal(existsSync(join(pluginCacheRoot(storageRoot), ".recovery-leftover")), true);
  assert.equal(loadInstalledPluginsSync(storageRoot).plugins[0]?.version, "1.0.2");
});

test("卸载后整个插件缓存目录消失，包括旧版本；数据目录按 keepData 处理", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-cache-uninstall-");
  const marketplaceRoot = await createTempRoot(t, "tcode-cache-uninstall-market-");
  await installVersion(storageRoot, marketplaceRoot, "1.0.0");
  await installVersion(storageRoot, marketplaceRoot, "1.0.1");
  const dataDirectory = join(storageRoot, "data", PLUGIN_ID);
  mkdirSync(dataDirectory, { recursive: true });
  writeFileSync(join(dataDirectory, "state.json"), "{}\n");

  const removed = await uninstallMarketplacePlugin({
    keepData: true,
    pluginId: PLUGIN_ID,
    removeCache: true,
    storageRoot,
  });

  assert.equal(removed?.id, PLUGIN_ID);
  assert.equal(existsSync(pluginCacheRoot(storageRoot)), false, "旧版本目录不应残留");
  assert.equal(existsSync(join(dataDirectory, "state.json")), true, "keepData 保留数据目录");
  assert.deepEqual(loadInstalledPluginsSync(storageRoot).plugins, []);
});

test("不带 removeCache 的卸载保留全部缓存目录", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-cache-keep-");
  const marketplaceRoot = await createTempRoot(t, "tcode-cache-keep-market-");
  await installVersion(storageRoot, marketplaceRoot, "1.0.0");
  await installVersion(storageRoot, marketplaceRoot, "1.0.1");

  await uninstallMarketplacePlugin({ pluginId: PLUGIN_ID, storageRoot });

  assert.deepEqual(visibleVersions(storageRoot), ["1.0.0", "1.0.1"]);
});

test("移除来源：没有已安装插件时回收暂存目录", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-cache-source-empty-");
  const marketplaceRoot = await createTempRoot(t, "tcode-cache-source-empty-market-");
  writeMarketplace(marketplaceRoot, "1.0.0");
  await addMarketplace({ source: { source: "directory", path: marketplaceRoot }, storageRoot });
  const staging = join(storageRoot, "marketplaces", MARKETPLACE_ID);
  assert.equal(existsSync(staging), true);

  await removeMarketplace({ marketplace: MARKETPLACE_ID, storageRoot });

  assert.equal(existsSync(staging), false);
  assert.equal(isDemoMarketplaceKnown(storageRoot), false);
});

test("移除来源：仍有已安装插件时保留暂存目录，最后一个插件卸载后回收", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-cache-source-used-");
  const marketplaceRoot = await createTempRoot(t, "tcode-cache-source-used-market-");
  await installVersion(storageRoot, marketplaceRoot, "1.0.0");
  const staging = join(storageRoot, "marketplaces", MARKETPLACE_ID);

  await removeMarketplace({ marketplace: MARKETPLACE_ID, storageRoot });
  assert.equal(existsSync(staging), true, "孤立插件仍依赖该来源的暂存副本");
  assert.equal(isDemoMarketplaceKnown(storageRoot), false);

  await uninstallMarketplacePlugin({ pluginId: PLUGIN_ID, removeCache: true, storageRoot });

  assert.equal(existsSync(staging), false, "来源已移除且没有插件依赖后应回收");
  assert.equal(existsSync(pluginCacheRoot(storageRoot)), false);
});

test("来源仍在已知市场里时，卸载最后一个插件不回收暂存目录", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-cache-source-known-");
  const marketplaceRoot = await createTempRoot(t, "tcode-cache-source-known-market-");
  await installVersion(storageRoot, marketplaceRoot, "1.0.0");
  const staging = join(storageRoot, "marketplaces", MARKETPLACE_ID);

  await uninstallMarketplacePlugin({ pluginId: PLUGIN_ID, removeCache: true, storageRoot });

  assert.equal(existsSync(join(staging, "marketplace.json")), true);
  assert.equal(isDemoMarketplaceKnown(storageRoot), true);
});

test("官方市场的插件卸载只删登记指向的版本目录，随包种子目录保留", async (t) => {
  const storageRoot = await createTempRoot(t, "tcode-cache-official-");
  const officialCache = join(storageRoot, "cache", TCODE_OFFICIAL_PLUGIN_MARKETPLACE, "demo");
  const installPath = join(officialCache, "1.0.0");
  const seedPath = join(officialCache, "0.9.0");
  writeManifest(installPath, { name: "demo", version: "1.0.0" });
  writeManifest(seedPath, { name: "demo", version: "0.9.0" });
  const id = `demo@${TCODE_OFFICIAL_PLUGIN_MARKETPLACE}`;
  writeFileSync(
    join(storageRoot, "installed_plugins.json"),
    `${JSON.stringify({
      version: 1,
      plugins: [
        {
          id,
          installedAt: "2026-01-01T00:00:00.000Z",
          installPath,
          marketplace: TCODE_OFFICIAL_PLUGIN_MARKETPLACE,
          name: "demo",
          scope: "user",
          version: "1.0.0",
        },
      ],
    })}\n`,
  );
  await saveInstalledPlugins(storageRoot, loadInstalledPluginsSync(storageRoot));
  assert.ok(
    readFileSync(join(storageRoot, "installed_plugins.json"), "utf8").includes("integrity"),
  );

  const removed = await uninstallMarketplacePlugin({
    pluginId: id,
    removeCache: true,
    storageRoot,
  });

  assert.equal(removed?.id, id);
  assert.equal(existsSync(installPath), false);
  assert.equal(existsSync(seedPath), true, "官方缓存是只读种子，不能被整目录回收");
});
