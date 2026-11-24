import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TCODE_HUB_PLUGIN_MARKETPLACE_ID, TCODE_HUB_PLUGIN_MARKETPLACE_PATH } from "@tcode/shared";
import { reconcileHubMarketplaceRecord } from "./hub-marketplace.js";
import {
  ensureDefaultPluginMarketplaces,
  loadKnownMarketplacesSync,
  type KnownMarketplaceRecord,
} from "./marketplace.js";

const NOW = "2026-09-29T00:00:00.000Z";
const HUB_ENV = { TCODE_BASE_URL: "http://10.0.0.5:51234" };
const HUB_URL = `http://10.0.0.5:51234${TCODE_HUB_PLUGIN_MARKETPLACE_PATH}`;

function hubRecord(overrides: Partial<KnownMarketplaceRecord> = {}): KnownMarketplaceRecord {
  return {
    id: TCODE_HUB_PLUGIN_MARKETPLACE_ID,
    name: TCODE_HUB_PLUGIN_MARKETPLACE_ID,
    source: { source: "url", url: HUB_URL },
    addedAt: "2026-01-01T00:00:00.000Z",
    pluginCount: 3,
    ...overrides,
  };
}

test("缺少 Hub 市场记录时按当前服务端点补种", () => {
  const { records, changed } = reconcileHubMarketplaceRecord([], NOW, HUB_ENV);
  assert.equal(changed, true);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0]?.source, { source: "url", url: HUB_URL });
  assert.equal(records[0]?.id, TCODE_HUB_PLUGIN_MARKETPLACE_ID);
  assert.equal(records[0]?.addedAt, NOW);
  assert.equal(records[0]?.pluginCount, 0);
});

test("记录已指向当前端点时保持原样，包括刷新时间与插件数", () => {
  const existing = hubRecord({ lastUpdated: "2026-09-01T00:00:00.000Z" });
  const { records, changed } = reconcileHubMarketplaceRecord([existing], NOW, HUB_ENV);
  assert.equal(changed, false);
  assert.deepEqual(records, [existing]);
});

test("端点变化时改写自动补种的记录并清空刷新时间与失败状态", () => {
  const stale = hubRecord({
    source: { source: "url", url: `http://old-hub:51234${TCODE_HUB_PLUGIN_MARKETPLACE_PATH}` },
    lastUpdated: "2026-09-01T00:00:00.000Z",
    lastRefreshFailure: {
      code: "marketplace_source_unavailable",
      failedAt: NOW,
      message: "旧地址不可达",
    },
  });
  const { records, changed } = reconcileHubMarketplaceRecord([stale], NOW, HUB_ENV);
  assert.equal(changed, true);
  assert.deepEqual(records[0]?.source, { source: "url", url: HUB_URL });
  assert.equal(records[0]?.lastUpdated, undefined);
  assert.equal(records[0]?.lastRefreshFailure, undefined);
  assert.equal(records[0]?.addedAt, stale.addedAt);
});

test("用户手工指向其它地址的记录不被覆盖", () => {
  const custom = hubRecord({
    source: { source: "url", url: "https://example.com/custom/market.json" },
  });
  const { records, changed } = reconcileHubMarketplaceRecord([custom], NOW, HUB_ENV);
  assert.equal(changed, false);
  assert.deepEqual(records, [custom]);
});

test("服务端点配置非法时不补种也不报错", () => {
  const { records, changed } = reconcileHubMarketplaceRecord([], NOW, {
    TCODE_BASE_URL: "not a url",
  });
  assert.equal(changed, false);
  assert.deepEqual(records, []);
});

test("其它市场记录在补种时保持不变且顺序不变", () => {
  const other: KnownMarketplaceRecord = {
    id: "personal",
    name: "personal",
    source: { source: "url", url: "https://example.com/m.json" },
    addedAt: NOW,
    pluginCount: 1,
  };
  const { records } = reconcileHubMarketplaceRecord([other], NOW, HUB_ENV);
  assert.deepEqual(
    records.map((record) => record.id),
    ["personal", TCODE_HUB_PLUGIN_MARKETPLACE_ID],
  );
  assert.deepEqual(records[0], other);
});

let storageRoot: string;
const previousBaseUrl = process.env.TCODE_BASE_URL;

before(async () => {
  storageRoot = await mkdtemp(join(tmpdir(), "tcode-hub-marketplace-"));
  process.env.TCODE_BASE_URL = HUB_ENV.TCODE_BASE_URL;
});

after(async () => {
  if (previousBaseUrl === undefined) delete process.env.TCODE_BASE_URL;
  else process.env.TCODE_BASE_URL = previousBaseUrl;
  await rm(storageRoot, { recursive: true, force: true });
});

test("ensureDefaultPluginMarketplaces 同时登记官方内置市场与 Hub 市场并持久化", async () => {
  await ensureDefaultPluginMarketplaces(storageRoot);
  const known = loadKnownMarketplacesSync(storageRoot);
  const hub = known.find((record) => record.id === TCODE_HUB_PLUGIN_MARKETPLACE_ID);
  assert.deepEqual(hub?.source, { source: "url", url: HUB_URL });
  assert.ok(known.some((record) => record.source.source === "bundled"));

  await ensureDefaultPluginMarketplaces(storageRoot);
  const again = loadKnownMarketplacesSync(storageRoot);
  assert.equal(again.filter((record) => record.id === TCODE_HUB_PLUGIN_MARKETPLACE_ID).length, 1);
});
