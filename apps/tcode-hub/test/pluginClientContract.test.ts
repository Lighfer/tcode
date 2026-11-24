import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
  buildMarketplaceManifest,
  HUB_MARKETPLACE_ID,
} from "../src/marketplace/marketplaceManifest.js";
import { pluginArchiveFile, publishPlugin } from "../src/marketplace/pluginPublisher.js";
import { createTestHub, listenOnAddress, type TestHub } from "./helpers.js";
import { importRepoModule } from "./repoModules.js";
import { pluginManifestEntry, writeZip } from "./zipFixtures.js";

interface KnownRecord {
  id: string;
  source: { source: string; url: string };
  pluginCount: number;
  lastUpdated?: string;
}

interface MarketplaceClient {
  ensureDefaultPluginMarketplaces(storageRoot: string): Promise<KnownRecord[]>;
  updateMarketplace(input: { marketplace: string; storageRoot: string }): Promise<KnownRecord[]>;
  loadMarketplaceManifestSync(
    storageRoot: string,
    marketplace: string,
  ): { plugins: Array<{ name: string; version?: string; listing?: { author?: string } }> } | null;
  installMarketplacePlugin(input: {
    marketplace: string;
    name: string;
    storageRoot: string;
  }): Promise<{ installed: Array<{ id: string; version: string; installPath: string }> }>;
}

interface SharedModule {
  TCODE_HUB_PLUGIN_MARKETPLACE_ID: string;
  createHubPluginMarketplaceDefault(origin: string): { id: string; description: string };
}

const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((entry) => entry?.family === "IPv4" && !entry.internal)?.address;

describe("客户端契约：真实客户端代码经 Hub 市场安装插件", () => {
  let client: MarketplaceClient;
  let testHub: TestHub;
  let storageRoot: string;
  let closeServer: (() => Promise<void>) | undefined;
  let origin: string;
  const previousBaseUrl = process.env.TCODE_BASE_URL;

  before(async () => {
    client = await importRepoModule<MarketplaceClient>(
      "apps/tcode-cli/packages/adapters/src/plugins/marketplace.ts",
    );
  });

  beforeEach(async () => {
    testHub = await createTestHub();
    storageRoot = await mkdtemp(join(tmpdir(), "tcode-hub-client-"));
  });

  afterEach(async () => {
    await closeServer?.();
    closeServer = undefined;
    await testHub.dispose();
    await rm(storageRoot, { recursive: true, force: true });
  });

  after(() => {
    if (previousBaseUrl === undefined) delete process.env.TCODE_BASE_URL;
    else process.env.TCODE_BASE_URL = previousBaseUrl;
  });

  const startHub = async (hostname?: string): Promise<void> => {
    const listening = await listenOnAddress(testHub.app, hostname);
    origin = listening.origin;
    closeServer = listening.close;
    process.env.TCODE_BASE_URL = origin;
  };

  const publish = async (version: string, skill = "hello"): Promise<void> => {
    const zip = await writeZip(join(testHub.root, `demo-${version}.zip`), [
      pluginManifestEntry({ name: "demo", version, description: "演示", author: "内网团队" }),
      {
        name: `skills/${skill}/SKILL.md`,
        data: `---\nname: ${skill}\ndescription: 演示技能\n---\n内容`,
      },
    ]);
    await publishPlugin(testHub.hub, zip);
  };

  const refresh = async (): Promise<KnownRecord> => {
    const [record] = await client.updateMarketplace({
      marketplace: HUB_MARKETPLACE_ID,
      storageRoot,
    });
    assert.ok(record, "Hub 市场刷新应成功");
    return record;
  };

  it("Hub 市场 id 与默认登记项和客户端共享常量一致", async () => {
    const shared = await importRepoModule<SharedModule>(
      "packages/shared/src/plugin-marketplaces.ts",
    );
    assert.equal(HUB_MARKETPLACE_ID, shared.TCODE_HUB_PLUGIN_MARKETPLACE_ID);
    const { description } = buildMarketplaceManifest([], "http://x") as { description: string };
    assert.equal(description, shared.createHubPluginMarketplaceDefault("http://x").description);
  });

  it("默认登记的 Hub 市场可被刷新，并安装出完整插件内容", async () => {
    await startHub();
    await publish("1.0.0");

    const seeded = (await client.ensureDefaultPluginMarketplaces(storageRoot)).find(
      (r) => r.id === HUB_MARKETPLACE_ID,
    );
    assert.equal(seeded?.source.url, `${origin}/marketplace/marketplace.json`);

    const record = await refresh();
    assert.equal(record.pluginCount, 1);
    assert.ok(record.lastUpdated);
    const manifest = client.loadMarketplaceManifestSync(storageRoot, HUB_MARKETPLACE_ID);
    assert.equal(manifest?.plugins[0]?.name, "demo");
    assert.equal(manifest?.plugins[0]?.listing?.author, "内网团队");

    const { installed } = await client.installMarketplacePlugin({
      marketplace: HUB_MARKETPLACE_ID,
      name: "demo",
      storageRoot,
    });
    assert.equal(installed[0]?.id, `demo@${HUB_MARKETPLACE_ID}`);
    assert.equal(installed[0]?.version, "1.0.0");
    const skill = await readFile(
      join(installed[0]!.installPath, "skills", "hello", "SKILL.md"),
      "utf8",
    );
    assert.match(skill, /演示技能/);
  });

  it("包内容与登记的 sha256 不一致时客户端拒绝安装", async () => {
    await startHub();
    await publish("1.0.0");
    await refresh();

    const record = testHub.hub.plugins.get("demo")!;
    await writeFile(
      pluginArchiveFile(testHub.hub.paths.pluginsDir, "demo", record.sha256),
      "被篡改的内容",
    );
    await assert.rejects(
      client.installMarketplacePlugin({
        marketplace: HUB_MARKETPLACE_ID,
        name: "demo",
        storageRoot,
      }),
      /sha256 mismatch/,
    );
  });

  it("管理员替换插件包后旧清单的地址失效，刷新清单即可安装新版本", async () => {
    await startHub();
    await publish("1.0.0");
    await refresh();
    await publish("2.0.0", "upgraded");

    await assert.rejects(
      client.installMarketplacePlugin({
        marketplace: HUB_MARKETPLACE_ID,
        name: "demo",
        storageRoot,
      }),
      /404/,
    );
    await refresh();
    const { installed } = await client.installMarketplacePlugin({
      marketplace: HUB_MARKETPLACE_ID,
      name: "demo",
      storageRoot,
    });
    assert.equal(installed[0]?.version, "2.0.0");
    assert.ok(existsSync(join(installed[0]!.installPath, "skills", "upgraded", "SKILL.md")));
  });

  it("下架后刷新，商店清单不再包含该插件", async () => {
    await startHub();
    await publish("1.0.0");
    await refresh();
    testHub.hub.plugins.remove("demo");
    const record = await refresh();
    assert.equal(record.pluginCount, 0);
    assert.deepEqual(
      client.loadMarketplaceManifestSync(storageRoot, HUB_MARKETPLACE_ID)?.plugins,
      [],
    );
  });

  it(
    "Hub 监听在非回环内网地址时，与服务端点同源的 http 下载地址被客户端接受",
    { skip: lanAddress ? false : "本机没有非回环 IPv4 地址" },
    async () => {
      await startHub(lanAddress);
      assert.ok(!origin.includes("127.0.0.1"));
      await publish("1.0.0");
      await refresh();
      const { installed } = await client.installMarketplacePlugin({
        marketplace: HUB_MARKETPLACE_ID,
        name: "demo",
        storageRoot,
      });
      assert.equal(installed[0]?.version, "1.0.0");
    },
  );

  it(
    "服务端点切换后旧清单失效，不再按旧端点的缓存发起下载",
    { skip: lanAddress ? false : "本机没有非回环 IPv4 地址" },
    async () => {
      await startHub(lanAddress);
      await publish("1.0.0");
      await refresh();
      process.env.TCODE_BASE_URL = "http://192.0.2.1:51234";
      await assert.rejects(
        client.installMarketplacePlugin({
          marketplace: HUB_MARKETPLACE_ID,
          name: "demo",
          storageRoot,
        }),
        /Marketplace not found for dependency/,
      );
    },
  );
});
