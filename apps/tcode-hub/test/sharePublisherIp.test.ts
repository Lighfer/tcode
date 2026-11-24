import assert from "node:assert/strict";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/store/database.js";
import { callAdmin, createAdminTestHub } from "./adminFixtures.js";
import type { TestHub } from "./helpers.js";
import {
  deviceToken,
  loadShareModules,
  prepareShare,
  type PreparedShare,
  type ShareModules,
} from "./shareFixtures.js";

const ORIGIN = "http://hub.test";
const OWNER = deviceToken("publisher-ip-owner");

interface ShareListItem {
  code: string;
  publisherIp: string | null;
}

/** 模拟 Node HTTP 连接的对端地址；Hub 只相信它，不相信请求头与请求体。 */
function fromAddress(address: string | undefined) {
  return address === undefined ? undefined : { incoming: { socket: { remoteAddress: address } } };
}

async function postShare(
  testHub: TestHub,
  path: string,
  body: unknown,
  address: string | undefined,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await testHub.app.request(
    `${ORIGIN}/api/v1/shares${path}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${OWNER}`,
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    },
    fromAddress(address),
  );
  const envelope = (await response.json()) as { data: Record<string, unknown> };
  return { status: response.status, data: envelope.data };
}

/** 没有附件的最小发布：准备 → 确认，两步都从同一个连接地址发出。 */
async function publishFrom(
  testHub: TestHub,
  prepared: PreparedShare,
  address: string | undefined,
  headers: Record<string, string> = {},
) {
  const preparation = await postShare(
    testHub,
    "/preparations",
    prepared.preparation,
    address,
    headers,
  );
  assert.equal(preparation.status, 200);
  const confirmed = await postShare(
    testHub,
    `/preparations/${preparation.data.preparation_id}/confirm`,
    prepared.confirmRequest,
    address,
    headers,
  );
  assert.equal(confirmed.status, 200);
  return { preparationId: preparation.data.preparation_id as string, confirmed };
}

describe("分享：发布者连接 IP", () => {
  let modules: ShareModules;
  let testHub: TestHub;

  before(async () => {
    modules = await loadShareModules();
  });

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const prepare = (
    clientRequestId: string,
    accessMode: PreparedShare["preparation"]["access_mode"] = "public_readonly",
  ) => prepareShare(modules, { accessMode, clientRequestId });

  const listShares = async (): Promise<ShareListItem[]> => {
    const result = await callAdmin<{ shares: ShareListItem[] }>(testHub, "GET", "/shares");
    assert.equal(result.status, 200);
    return result.body.data.shares;
  };

  it("记录创建分享时的实际连接 IP，转发头与请求体里的同名字段都不生效", async () => {
    const prepared = prepare("req-forwarded");
    const preparation = await postShare(
      testHub,
      "/preparations",
      { ...prepared.preparation, publisher_ip: "10.6.6.6" },
      "10.20.30.40",
      { "x-forwarded-for": "10.9.9.9", "x-real-ip": "10.8.8.8", forwarded: "for=10.7.7.7" },
    );
    assert.equal(preparation.status, 200);

    const stored = testHub.hub.shares.findById(preparation.data.preparation_id as string);
    assert.equal(stored?.publisherIp, "10.20.30.40");

    const confirmed = await postShare(
      testHub,
      `/preparations/${preparation.data.preparation_id}/confirm`,
      prepared.confirmRequest,
      "10.20.30.40",
    );
    assert.equal(confirmed.status, 200);
    const [item] = await listShares();
    assert.equal(item?.code, confirmed.data.share_code);
    assert.equal(item?.publisherIp, "10.20.30.40");
  });

  it("IPv4 映射的 IPv6 地址记为 IPv4，纯 IPv6 地址原样记录", async () => {
    const mapped = await publishFrom(testHub, prepare("req-mapped"), "::ffff:10.1.2.3");
    const ipv6 = await publishFrom(testHub, prepare("req-ipv6"), "2001:db8::1");

    assert.equal(testHub.hub.shares.findById(mapped.preparationId)?.publisherIp, "10.1.2.3");
    assert.equal(testHub.hub.shares.findById(ipv6.preparationId)?.publisherIp, "2001:db8::1");
  });

  it("取不到连接地址或地址不是合法 IP 时为空，列表返回 null", async () => {
    const unknown = await publishFrom(testHub, prepare("req-no-peer"), undefined);
    const invalid = await publishFrom(testHub, prepare("req-invalid-peer"), "not-an-ip");

    assert.equal(testHub.hub.shares.findById(unknown.preparationId)?.publisherIp, null);
    assert.equal(testHub.hub.shares.findById(invalid.preparationId)?.publisherIp, null);
    const items = await listShares();
    assert.equal(items.length, 2);
    for (const item of items) assert.strictEqual(item.publisherIp, null);
  });

  it("同一请求标识的重放沿用首次记录的 IP", async () => {
    const prepared = prepare("req-replay");
    const first = await postShare(testHub, "/preparations", prepared.preparation, "10.1.1.1");
    const replay = await postShare(testHub, "/preparations", prepared.preparation, "10.2.2.2");

    assert.equal(replay.data.preparation_id, first.data.preparation_id);
    assert.equal(
      testHub.hub.shares.findById(first.data.preparation_id as string)?.publisherIp,
      "10.1.1.1",
    );
  });

  it("准备过期被丢弃后重新创建，记录新请求的 IP", async () => {
    const prepared = prepare("req-expired");
    const first = await postShare(testHub, "/preparations", prepared.preparation, "10.1.1.1");
    testHub.hub.db
      .prepare("UPDATE shares SET expires_at = 1 WHERE id = ?")
      .run(first.data.preparation_id as string);

    const second = await postShare(testHub, "/preparations", prepared.preparation, "10.2.2.2");

    assert.notEqual(second.data.preparation_id, first.data.preparation_id);
    assert.equal(testHub.hub.shares.findById(first.data.preparation_id as string), undefined);
    assert.equal(
      testHub.hub.shares.findById(second.data.preparation_id as string)?.publisherIp,
      "10.2.2.2",
    );
  });

  it("发布、预览与导入的响应都不含发布者 IP", async () => {
    const prepared = prepare("req-hidden", "public_importable");
    const published = await publishFrom(testHub, prepared, "10.77.66.55");
    const code = published.confirmed.data.share_code as string;

    const preview = await testHub.app.request(`${ORIGIN}/api/v1/shares/${code}/preview`);
    const continuation = await postShare(
      testHub,
      `/${code}/continuation`,
      { schema_version: 1, client_request_id: "continue-1" },
      "10.88.99.11",
    );
    assert.equal(preview.status, 200);
    assert.equal(continuation.status, 200);

    for (const body of [
      JSON.stringify(published.confirmed.data),
      await preview.text(),
      JSON.stringify(continuation.data),
    ]) {
      assert.doesNotMatch(body, /10\.77\.66\.55/u);
      assert.doesNotMatch(body, /publisher/iu);
    }
  });
});

describe("数据库迁移：分享发布者 IP", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const columns = (db: DatabaseSync) =>
    db.prepare("SELECT name, type FROM pragma_table_info('shares')").all() as Array<{
      name: string;
      type: string;
    }>;

  it("从没有该列的旧库升级：原有分享保持不变，发布者 IP 为空，重复启动不报错", () => {
    const now = Date.now();
    testHub.hub.shares.createPreparation({
      id: "legacy-share",
      code: "legacy-code",
      ownerId: deviceToken("legacy-owner"),
      clientRequestId: "legacy-request",
      title: "升级前的分享",
      accessMode: "public_readonly",
      payloadSha256: "a".repeat(64),
      artifactCount: 0,
      createdAt: now,
      expiresAt: now + 60_000,
      publisherIp: "10.1.2.3",
    });
    testHub.hub.shares.confirm("legacy-share", {
      rowsJson: "[]",
      projectionSha256: "b".repeat(64),
      artifactSetSha256: "c".repeat(64),
      confirmedAt: now,
      expiresAt: now + 3_600_000,
    });
    const databasePath = testHub.hub.paths.database;
    testHub.hub.db.close();

    // 还原成升级前（结构版本 13）的状态：分享表没有 publisher_ip 及 15 的新增列/索引，其余数据原样保留。
    const legacy = new DatabaseSync(databasePath);
    legacy.exec(`
      DROP INDEX shares_owner_mine;
      ALTER TABLE shares DROP COLUMN revoked_at;
      ALTER TABLE shares DROP COLUMN source_session_id;
      ALTER TABLE shares DROP COLUMN ttl_ms;
      ALTER TABLE shares DROP COLUMN publisher_ip;
      PRAGMA user_version = 13;
    `);
    assert.equal(
      columns(legacy).some((column) => column.name === "publisher_ip"),
      false,
    );
    legacy.close();

    const upgraded = openDatabase(databasePath);
    try {
      assert.deepEqual(
        columns(upgraded)
          .filter((column) => column.name === "publisher_ip")
          .map((column) => ({ ...column })),
        [{ name: "publisher_ip", type: "TEXT" }],
      );
      const row = upgraded
        .prepare("SELECT title, status, publisher_ip FROM shares WHERE id = 'legacy-share'")
        .get() as { title: string; status: string; publisher_ip: string | null };
      assert.deepEqual(
        { ...row },
        {
          title: "升级前的分享",
          status: "confirmed",
          publisher_ip: null,
        },
      );
      assert.equal(
        (upgraded.prepare("PRAGMA integrity_check").get() as { integrity_check: string })
          .integrity_check,
        "ok",
      );
    } finally {
      upgraded.close();
    }

    const reopened = openDatabase(databasePath);
    try {
      assert.equal(columns(reopened).filter((column) => column.name === "publisher_ip").length, 1);
    } finally {
      reopened.close();
    }
  });
});
