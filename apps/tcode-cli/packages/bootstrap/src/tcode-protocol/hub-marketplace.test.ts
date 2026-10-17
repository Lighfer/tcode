import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { loadKnownMarketplacesSync, loadMarketplaceManifestSync } from "@tcode/adapters/plugins";
import { TCODE_HUB_PLUGIN_MARKETPLACE_ID } from "@tcode/shared";
import {
  HUB_MARKETPLACE_REFRESH_TIMEOUT_MS,
  HUB_MARKETPLACE_STALE_MS,
  refreshHubMarketplaceIfStale,
} from "./hub-marketplace.js";

const MANIFEST = {
  name: TCODE_HUB_PLUGIN_MARKETPLACE_ID,
  description: "测试市场",
  plugins: [
    {
      name: "demo",
      version: "1.0.0",
      source: { source: "url", type: "zip", url: "http://127.0.0.1/x.zip", sha256: "0".repeat(64) },
    },
  ],
};

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

let server: Server;
let origin: string;
let handler: Handler;
let requestCount: number;
let storageRoot: string;
const previousBaseUrl = process.env.TCODE_BASE_URL;

const serveManifest: Handler = (_request, response) => {
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(MANIFEST));
};

before(async () => {
  server = createServer((request, response) => {
    requestCount += 1;
    handler(request, response);
  });
  await new Promise<void>((resolveListening) => server.listen(0, "127.0.0.1", resolveListening));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.TCODE_BASE_URL = origin;
});

after(async () => {
  if (previousBaseUrl === undefined) delete process.env.TCODE_BASE_URL;
  else process.env.TCODE_BASE_URL = previousBaseUrl;
  server.closeAllConnections();
  await new Promise<void>((resolveClosed) => server.close(() => resolveClosed()));
});

// 退避与在途状态按存储根目录隔离，每个用例使用独立目录即可互不影响。
beforeEach(async () => {
  requestCount = 0;
  handler = serveManifest;
  storageRoot = await mkdtemp(join(tmpdir(), "tcode-hub-refresh-"));
});

afterEach(async () => {
  await rm(storageRoot, { recursive: true, force: true });
});

const hubRecord = () =>
  loadKnownMarketplacesSync(storageRoot).find(
    (record) => record.id === TCODE_HUB_PLUGIN_MARKETPLACE_ID,
  );

async function ageHubRecord(): Promise<void> {
  const file = join(storageRoot, "known_marketplaces.json");
  const state = JSON.parse(await readFile(file, "utf8")) as {
    marketplaces: Array<{ id: string; lastUpdated?: string }>;
  };
  const record = state.marketplaces.find((item) => item.id === TCODE_HUB_PLUGIN_MARKETPLACE_ID)!;
  record.lastUpdated = new Date(Date.now() - HUB_MARKETPLACE_STALE_MS - 1000).toISOString();
  await writeFile(file, JSON.stringify(state));
}

test("首次调用拉取 Hub 清单并落盘，记录刷新时间与插件数", async () => {
  await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  assert.equal(requestCount, 1);
  assert.equal(hubRecord()?.pluginCount, 1);
  assert.ok(hubRecord()?.lastUpdated);
  assert.equal(hubRecord()?.lastRefreshFailure, undefined);
  const manifest = loadMarketplaceManifestSync(storageRoot, TCODE_HUB_PLUGIN_MARKETPLACE_ID);
  assert.deepEqual(
    manifest?.plugins.map((plugin) => plugin.name),
    ["demo"],
  );
});

test("缓存新鲜时不再请求，陈旧后重新拉取", async () => {
  await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  assert.equal(requestCount, 1);

  await ageHubRecord();
  await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  assert.equal(requestCount, 2);
});

test("并发调用共享同一次拉取", async () => {
  await Promise.all([
    refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot }),
    refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot }),
    refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot }),
  ]);
  assert.equal(requestCount, 1);
});

test("Hub 返回错误时静默进入退避，不写刷新告警，也不会每次打开商店都重试", async () => {
  handler = (_request, response) => {
    response.statusCode = 500;
    response.end("boom");
  };
  await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  assert.equal(requestCount, 1);
  assert.equal(hubRecord()?.lastRefreshFailure, undefined);
  assert.equal(loadMarketplaceManifestSync(storageRoot, TCODE_HUB_PLUGIN_MARKETPLACE_ID), null);

  await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  assert.equal(requestCount, 1);
});

test("Hub 无响应时有界等待，商店不会被长时间阻塞", async () => {
  handler = () => undefined;
  const startedAt = Date.now();
  await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed < HUB_MARKETPLACE_REFRESH_TIMEOUT_MS + 2_000, `等待了 ${elapsed}ms`);
  assert.equal(requestCount, 1);

  await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  assert.equal(requestCount, 1);
});

test("服务端点配置非法时不补种也不发起请求", async () => {
  process.env.TCODE_BASE_URL = "not a url";
  try {
    await refreshHubMarketplaceIfStale({ pluginStorageRoot: storageRoot });
  } finally {
    process.env.TCODE_BASE_URL = origin;
  }
  assert.equal(requestCount, 0);
  assert.equal(hubRecord(), undefined);
});
