import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import { publishBuiltinRelease } from "../src/catalog/builtinRelease.js";
import {
  BUNDLED_RELEASE_FILE,
  INTRANET_TEMPLATE_ID,
  loadBundledRelease,
  releaseWithIntranetTemplate,
} from "./catalogFixtures.js";
import { createTestHub, listenOnAddress, type TestHub } from "./helpers.js";
import { fetchApiClient, importRepoModule } from "./repoModules.js";

interface TemplateMap {
  has(templateId: string): boolean;
}

interface Release {
  revision: number;
  config: { providerTemplates: TemplateMap };
}

interface BuiltinSource {
  read(): Promise<{ revision: string; providerTemplates: TemplateMap }>;
  applyRemoteRelease(release: Release): Promise<"updated" | "unchanged" | "stale">;
  dispose(): void;
}

interface ProviderNodeModule {
  downloadTCodeBuiltinRelease(options: {
    endpointOrigin: string;
    appVersion: string;
    platform: string;
    request: (url: string | URL, init: RequestInit) => Promise<Response>;
  }): Promise<Release | null>;
  decodeTCodeBuiltinRelease(input: unknown): Release;
  createNodeTCodeBuiltinProviderConfigSource(options: {
    bundledFilePath: string;
    activeFilePath: string;
    watch: boolean;
  }): BuiltinSource;
  TCodeBuiltinRemoteSynchronizer: new (options: {
    source: BuiltinSource;
    controlFilePath: string;
    resolveEndpointKey: () => string;
    fetchRelease: (endpointKey: string, signal: AbortSignal) => Promise<Release | null>;
  }) => { refresh(options?: { force?: boolean }): Promise<string> };
}

describe("客户端契约：真实内置目录刷新链路经 Hub 下发", () => {
  let providerNode: ProviderNodeModule;
  let testHub: TestHub | undefined;
  let closeServer: (() => Promise<void>) | undefined;
  let cacheDir: string;
  let origin: string;

  before(async () => {
    providerNode = await importRepoModule<ProviderNodeModule>(
      "packages/provider-node/src/index.ts",
    );
  });

  beforeEach(async () => {
    cacheDir = await mkdtemp(join(tmpdir(), "tcode-hub-catalog-"));
  });

  afterEach(async () => {
    await closeServer?.();
    closeServer = undefined;
    await testHub?.dispose();
    testHub = undefined;
    await rm(cacheDir, { recursive: true, force: true });
  });

  const startHub = async (env: NodeJS.ProcessEnv = {}): Promise<TestHub> => {
    testHub = await createTestHub(env);
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
    return testHub;
  };

  const download = () =>
    providerNode.downloadTCodeBuiltinRelease({
      endpointOrigin: origin,
      appVersion: "0.0.0",
      platform: "win32-x64",
      request: (url, init) => fetchApiClient.request(url, init),
    });

  const publishToHub = async (hub: TestHub, revision: number, baseUrl?: string): Promise<void> => {
    await publishBuiltinRelease(
      hub.hub.paths,
      JSON.stringify(await releaseWithIntranetTemplate(revision, baseUrl)),
    );
  };

  it("未发布时客户端得到空结果，继续使用自身内置目录", async () => {
    await startHub();
    assert.equal(await download(), null);
  });

  it("发布后客户端接受同源 http 下载地址，并解码出新增的内网模板", async () => {
    const hub = await startHub();
    await publishToHub(hub, 200);

    const release = await download();
    assert.ok(release);
    assert.equal(release.revision, 200);
    assert.equal(release.config.providerTemplates.has(INTRANET_TEMPLATE_ID), true);
    assert.equal(release.config.providerTemplates.has("moonshot-kimi"), true);
  });

  it("完整刷新链路：同步器下载并应用后快照包含新模板，重复刷新为未变化，更低 revision 判为过期", async () => {
    const hub = await startHub();
    const baseline = await loadBundledRelease();
    await publishToHub(hub, baseline.revision + 1);

    const source = providerNode.createNodeTCodeBuiltinProviderConfigSource({
      bundledFilePath: BUNDLED_RELEASE_FILE,
      activeFilePath: join(cacheDir, "active", "tcode-builtin.json"),
      watch: false,
    });
    try {
      assert.equal((await source.read()).providerTemplates.has(INTRANET_TEMPLATE_ID), false);

      const synchronizer = new providerNode.TCodeBuiltinRemoteSynchronizer({
        source,
        controlFilePath: join(cacheDir, "active", "refresh.json"),
        resolveEndpointKey: () => origin,
        fetchRelease: (endpointKey) =>
          providerNode.downloadTCodeBuiltinRelease({
            endpointOrigin: endpointKey,
            appVersion: "0.0.0",
            platform: "win32-x64",
            request: (url, init) => fetchApiClient.request(url, init),
          }),
      });
      assert.equal(await synchronizer.refresh({ force: true }), "updated");
      assert.equal((await source.read()).providerTemplates.has(INTRANET_TEMPLATE_ID), true);
      assert.equal(await synchronizer.refresh({ force: true }), "unchanged");

      assert.equal(
        await source.applyRemoteRelease(providerNode.decodeTCodeBuiltinRelease(baseline)),
        "stale",
      );
    } finally {
      source.dispose();
    }
  });

  it("Hub 对外地址与客户端连接的端点不同源且为 http 时，客户端拒绝下载目录", async () => {
    const hub = await startHub({ HUB_PUBLIC_URL: "http://advertised.internal.example:51234" });
    await publishToHub(hub, 300);
    await assert.rejects(download(), /TCode Built-in client-config: unsafe download url/);
  });
});
