import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createTestHub, listenOnAddress } from "./helpers.js";
import { pluginArchiveFile, publishPlugin } from "../src/marketplace/pluginPublisher.js";
import { importRepoModule } from "./repoModules.js";
import { prepareComputerUseFixture } from "./zipFixtures.js";

test("完整 Computer Use 包经隔离 Hub 发布、下载、校验、客户端安装与重装", async () => {
  const repoRoot = resolve(import.meta.dirname, "../../..");
  const fixture = await prepareComputerUseFixture();
  const archive = fixture.archive;
  const client = await importRepoModule<any>(
    "apps/tcode-cli/packages/adapters/src/plugins/marketplace.ts",
  );
  const adapter = await importRepoModule<any>(
    "apps/tcode-cli/packages/adapters/src/plugins/index.ts",
  );
  const runtime = await importRepoModule<any>("packages/tcode-cua/plugin-runtime.js");
  const hub = await createTestHub();
  const server = await listenOnAddress(hub.app);
  const previous = process.env.TCODE_BASE_URL;
  const previousAppVersion = process.env.TCODE_APP_VERSION;
  const previousHostElectron = process.env.TCODE_HOST_ELECTRON_VERSION;
  process.env.TCODE_BASE_URL = server.origin;
  delete process.env.TCODE_APP_VERSION;
  delete process.env.TCODE_HOST_ELECTRON_VERSION;
  const storageRoot = resolve(
    repoRoot,
    ".agent-runtime/tests/computer-use/hub-contract",
    String(Date.now()),
  );
  await mkdir(storageRoot, { recursive: true });
  const bootstrap = await importRepoModule<any>("apps/tcode-cli/packages/bootstrap/src/plugins.ts");
  const userConfigPath = join(storageRoot, "user-config.json");
  const workingDirectory = join(storageRoot, "workspace");
  await mkdir(workingDirectory, { recursive: true });
  await writeFile(userConfigPath, "{}");
  try {
    const record = await publishPlugin(hub.hub, archive);
    assert.equal(record.version, fixture.version);
    assert.equal(
      record.sha256,
      createHash("sha256")
        .update(await readFile(archive))
        .digest("hex"),
    );
    client.ensureDefaultPluginMarketplaces(storageRoot);
    const refreshed = await client.updateMarketplace({ marketplace: "tcode-hub", storageRoot });
    assert.equal(refreshed.length, 1, "隔离 Hub 清单必须由真实客户端刷新成功");
    const catalog = client.loadMarketplaceManifestSync(storageRoot, "tcode-hub");
    const entry = catalog.plugins.find((plugin: any) => plugin.name === "computer-use");
    const downloaded = await fetch(entry.source.url);
    assert.equal(downloaded.status, 200);
    assert.equal(
      createHash("sha256")
        .update(Buffer.from(await downloaded.arrayBuffer()))
        .digest("hex"),
      record.sha256,
    );
    const cliInstalled = await bootstrap.installTCodeMarketplacePlugin({
      marketplace: "tcode-hub",
      pluginName: "computer-use",
      pluginStorageRoot: storageRoot,
      userConfigPath,
      workingDirectory,
      officialPluginRoots: [],
    });
    assert.deepEqual(cliInstalled.diagnostics, []);
    assert.equal(
      cliInstalled.installedPlugins[0].enabled,
      false,
      "真实客户端安装命令必须保持默认关闭",
    );
    const installed = { installed: client.listInstalledPluginRecords(storageRoot) };
    assert.equal(installed.installed[0].id, "computer-use@tcode-hub");
    const discover = (enabledPlugins: Record<string, boolean>) =>
      adapter.discoverNodePluginsSync({
        storageRoot,
        workingDirectory: process.cwd(),
        config: {
          enabled: true,
          dirs: [],
          enabledPlugins,
          options: {},
          extraKnownMarketplaces: {},
          suppressedBuiltins: [],
        },
      });
    assert.equal(discover({}).plugins[0]?.enabled, false);
    assert.equal(discover({ "computer-use@tcode-hub": true }).plugins[0]?.enabled, true);
    const descriptor = await runtime.resolveInstalledComputerUseRuntime({
      pluginRoot: installed.installed[0].installPath,
      platform: "win32",
      arch: "x64",
      electronVersion: "41.0.3",
      clientVersion: "0.0.11",
    });
    await client.uninstallMarketplacePlugin({
      pluginId: "computer-use@tcode-hub",
      storageRoot,
    });
    assert.equal(discover({}).plugins.length, 0);
    const reinstalled = await client.installMarketplacePlugin({
      marketplace: "tcode-hub",
      name: "computer-use",
      storageRoot,
    });
    assert.equal(reinstalled.installed[0].version, fixture.version);
    // 使用真实新输入构建的完整分发包，覆盖原生文件与 Electron 契约同时升级。
    const nextFixture = await prepareComputerUseFixture(true);
    const nextArchive = nextFixture.archive;
    const nextRecord = await publishPlugin(hub.hub, nextArchive);
    // 这里模拟已由主进程确认的新宿主事实；最终包还须验证真实 Main→Host→Agent 传播。
    process.env.TCODE_APP_VERSION = "0.0.18";
    process.env.TCODE_HOST_ELECTRON_VERSION = "44.7.0";
    await client.updateMarketplace({ marketplace: "tcode-hub", storageRoot });
    const publishedPath = pluginArchiveFile(
      hub.hub.paths.pluginsDir,
      "computer-use",
      nextRecord.sha256,
    );
    await writeFile(publishedPath, "隔离测试：下载包被篡改");
    await assert.rejects(
      client.installMarketplacePlugin({
        marketplace: "tcode-hub",
        name: "computer-use",
        storageRoot,
      }),
      /sha256 mismatch/,
    );
    assert.deepEqual(client.listInstalledPluginRecords(storageRoot), reinstalled.installed);
    await runtime.resolveInstalledComputerUseRuntime({
      pluginRoot: reinstalled.installed[0].installPath,
      platform: "win32",
      arch: "x64",
      electronVersion: "44.7.0",
      clientVersion: "0.0.18",
    });
    await writeFile(publishedPath, await readFile(nextArchive));
    await writeFile(
      userConfigPath,
      JSON.stringify({ plugins: { enabledPlugins: { "computer-use@tcode-hub": true } } }),
    );
    const updated = await bootstrap.updateTCodeMarketplacePlugin({
      pluginId: "computer-use@tcode-hub",
      pluginStorageRoot: storageRoot,
      userConfigPath,
      workingDirectory,
      officialPluginRoots: [],
    });
    assert.equal(updated.previousVersion, fixture.version);
    assert.equal(updated.installedPlugins[0].version, nextFixture.version);
    assert.equal(updated.installedPlugins[0].enabled, true);
    assert.equal(
      client.listInstalledPluginRecords(storageRoot)[0].installedAt,
      reinstalled.installed[0].installedAt,
    );
    const updatedDescriptor = await runtime.resolveInstalledComputerUseRuntime({
      pluginRoot: client.listInstalledPluginRecords(storageRoot)[0].installPath,
      platform: "win32",
      arch: "x64",
      electronVersion: "44.7.0",
      clientVersion: "0.0.18",
    });
    assert.equal(updatedDescriptor.pluginVersion, nextFixture.version);
    const updatedManifest = JSON.parse(
      await readFile(join(updatedDescriptor.pluginRoot, "computer-use-runtime.json"), "utf8"),
    );
    assert.ok(updatedManifest.files["runtime/helper/dist/tcode/windows-uia-bridge.exe"]);
    assert.equal(
      updatedManifest.files["runtime/helper/build/Release/ax_native.node"],
      "11f8bc9c053636fd7199a1e5802a82df652db6bf5ae232165bc530da7530b534",
    );
    // 0.6.7 修复版：Git 固定的真实包经同一隔离 Hub 发布，已安装 0.6.6 的客户端逐级升级。
    // 修复只在 TCode 适配层，原生模块字节与 0.6.6 相同；启用状态和首次安装时间必须保留。
    const assets = await importRepoModule<{
      resolveComputerUseArchive(
        kind: "distributionRepair",
      ): Promise<{ path: string; version: string }>;
    }>("scripts/source-assets.mjs");
    const repair = await assets.resolveComputerUseArchive("distributionRepair");
    const repairRecord = await publishPlugin(hub.hub, repair.path);
    assert.equal(repairRecord.version, repair.version);
    await client.updateMarketplace({ marketplace: "tcode-hub", storageRoot });
    const repaired = await bootstrap.updateTCodeMarketplacePlugin({
      pluginId: "computer-use@tcode-hub",
      pluginStorageRoot: storageRoot,
      userConfigPath,
      workingDirectory,
      officialPluginRoots: [],
    });
    assert.equal(repaired.previousVersion, nextFixture.version);
    assert.equal(repaired.installedPlugins[0].version, repair.version);
    assert.equal(repaired.installedPlugins[0].enabled, true);
    assert.equal(
      client.listInstalledPluginRecords(storageRoot)[0].installedAt,
      reinstalled.installed[0].installedAt,
    );
    const repairedDescriptor = await runtime.resolveInstalledComputerUseRuntime({
      pluginRoot: client.listInstalledPluginRecords(storageRoot)[0].installPath,
      platform: "win32",
      arch: "x64",
      electronVersion: "44.7.0",
      clientVersion: "0.0.18",
    });
    assert.equal(repairedDescriptor.pluginVersion, repair.version);
    const repairedManifest = JSON.parse(
      await readFile(join(repairedDescriptor.pluginRoot, "computer-use-runtime.json"), "utf8"),
    );
    assert.equal(
      repairedManifest.files["runtime/helper/build/Release/ax_native.node"],
      updatedManifest.files["runtime/helper/build/Release/ax_native.node"],
      "0.6.7 不修改原生模块，字节必须与 0.6.6 相同",
    );
    await writeFile(
      `${storageRoot}/evidence.json`,
      JSON.stringify(
        {
          source: "隔离 Hub 与真实客户端代码",
          archiveSha256: record.sha256,
          descriptor,
          defaultEnabled: false,
          reinstall: true,
          updateFailureRetainedOldVersion: true,
          independentUpdate: updatedDescriptor,
          repairUpdate: repairedDescriptor,
        },
        null,
        2,
      ),
    );
  } finally {
    if (previous === undefined) delete process.env.TCODE_BASE_URL;
    else process.env.TCODE_BASE_URL = previous;
    if (previousAppVersion === undefined) delete process.env.TCODE_APP_VERSION;
    else process.env.TCODE_APP_VERSION = previousAppVersion;
    if (previousHostElectron === undefined) delete process.env.TCODE_HOST_ELECTRON_VERSION;
    else process.env.TCODE_HOST_ELECTRON_VERSION = previousHostElectron;
    await server.close();
    await hub.dispose();
  }
});
