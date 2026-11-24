import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ShareStore } from "../src/store/shares.js";
import { callAdmin, createAdminTestHub } from "./adminFixtures.js";
import type { TestHub } from "./helpers.js";
import { spyOnStatements } from "./statementSpy.js";

/** 单条分享的正文可达 32 MB；测试里用 200 KB 的占位正文，足以让「误读正文」体现在语句文本上。 */
const LARGE_TEXT = JSON.stringify({ rows: "x".repeat(200_000) });
const FUTURE = Date.UTC(2099, 0, 1);

interface ShareFixture {
  readonly index: number;
  readonly confirmedAt: number | null;
  readonly uploadedArtifacts: number;
}

/** 通过正式的存储接口建立分享：已确认的带正文与内容块，准备阶段的只有登记信息。 */
function createShare(testHub: TestHub, fixture: ShareFixture): string {
  const id = `share-${fixture.index}`;
  const { shares } = testHub.hub;
  shares.createPreparation({
    id,
    code: `code-${fixture.index}`,
    ownerId: `owner-${String(fixture.index).padStart(12, "0")}-tail`,
    clientRequestId: `request-${fixture.index}`,
    title: `分享 ${fixture.index}`,
    accessMode: "private",
    payloadSha256: "a".repeat(64),
    artifactCount: 3,
    createdAt: 1_000 + fixture.index,
    expiresAt: FUTURE,
    publisherIp: `10.0.0.${fixture.index}`,
  });
  for (let upload = 0; upload < fixture.uploadedArtifacts; upload += 1) {
    shares.upsertArtifact(id, {
      artifactId: `artifact-${upload}`,
      sizeBytes: 10,
      descriptorJson: "{}",
    });
  }
  if (fixture.confirmedAt !== null) {
    const confirmed = shares.confirm(id, {
      rowsJson: LARGE_TEXT,
      contentBlocksJson: LARGE_TEXT,
      contentBlocksSha256: "b".repeat(64),
      projectionSha256: "c".repeat(64),
      artifactSetSha256: "d".repeat(64),
      confirmedAt: fixture.confirmedAt,
      expiresAt: FUTURE,
    });
    assert.ok(confirmed, `${id} 应当确认成功`);
  }
  return id;
}

/** 三个已确认（确认时间先后不同）与一个仍在准备阶段的分享。 */
function createFixtures(testHub: TestHub): void {
  createShare(testHub, { index: 1, confirmedAt: 5_000, uploadedArtifacts: 2 });
  createShare(testHub, { index: 2, confirmedAt: 9_000, uploadedArtifacts: 0 });
  createShare(testHub, { index: 3, confirmedAt: 7_000, uploadedArtifacts: 3 });
  createShare(testHub, { index: 4, confirmedAt: null, uploadedArtifacts: 1 });
}

const HEAVY_COLUMNS = /rows_json|content_blocks_json|shares\.\*|SELECT \*/u;

describe("分享：计数与列表只读取摘要列", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
    createFixtures(testHub);
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("countConfirmed 只统计已确认的分享，删除后随之减少", () => {
    assert.equal(testHub.hub.shares.countConfirmed(), 3);
    assert.ok(testHub.hub.shares.delete("share-2"));
    assert.equal(testHub.hub.shares.countConfirmed(), 2);
  });

  it("listConfirmed 按确认时间倒序返回摘要与已上传附件数，不含分享正文", () => {
    const summaries = testHub.hub.shares.listConfirmed();

    assert.deepEqual(
      summaries.map((summary) => [summary.code, summary.uploadedArtifacts]),
      [
        ["code-2", 0],
        ["code-3", 3],
        ["code-1", 2],
      ],
    );
    assert.deepEqual(summaries[1], {
      id: "share-3",
      code: "code-3",
      ownerId: "owner-000000000003-tail",
      clientRequestId: "request-3",
      title: "分享 3",
      accessMode: "private",
      payloadSha256: "a".repeat(64),
      artifactCount: 3,
      status: "confirmed",
      contentBlocksSha256: "b".repeat(64),
      projectionSha256: "c".repeat(64),
      artifactSetSha256: "d".repeat(64),
      createdAt: 1_003,
      confirmedAt: 7_000,
      expiresAt: FUTURE,
      publisherIp: "10.0.0.3",
      ttlMs: null,
      sourceSessionId: null,
      revokedAt: null,
      uploadedArtifacts: 3,
    });
    for (const summary of summaries) {
      assert.ok(!("rowsJson" in summary) && !("contentBlocksJson" in summary), summary.code);
    }
  });

  it("计数与列表语句都不读取 rows_json 与 content_blocks_json", () => {
    const spy = spyOnStatements(testHub.hub.db);
    const store = new ShareStore(spy.db);
    store.countConfirmed();
    store.listConfirmed();
    store.findSummaryById("share-3");
    store.listByOwner({
      ownerId: "owner-000000000003-tail",
      now: 1,
      limit: 20,
    });

    assert.equal(spy.statements.length, 4);
    for (const statement of spy.statements) {
      assert.doesNotMatch(statement.sql, HEAVY_COLUMNS, statement.sql);
    }
  });

  it("概览的分享数量等于已确认分享数，且不读取分享正文", async () => {
    const spy = spyOnStatements(testHub.hub.db);
    testHub.hub.shares = new ShareStore(spy.db);

    const response = await callAdmin<{ counts: { shares: number } }>(testHub, "GET", "/overview");

    assert.equal(response.status, 200);
    assert.equal(response.body.data.counts.shares, 3);
    const shareStatements = spy.statements.filter((statement) => /\bshares\b/u.test(statement.sql));
    assert.ok(shareStatements.length > 0, "概览应当查询分享");
    for (const statement of shareStatements) {
      assert.doesNotMatch(statement.sql, HEAVY_COLUMNS, statement.sql);
    }
  });

  it("分享列表接口返回摘要，按确认时间倒序，所有者只给前缀", async () => {
    const spy = spyOnStatements(testHub.hub.db);
    testHub.hub.shares = new ShareStore(spy.db);

    const response = await callAdmin<{
      shares: Array<{ code: string; uploadedArtifacts: number; ownerPrefix: string }>;
    }>(testHub, "GET", "/shares");

    assert.equal(response.status, 200);
    assert.deepEqual(
      response.body.data.shares.map((share) => [share.code, share.uploadedArtifacts]),
      [
        ["code-2", 0],
        ["code-3", 3],
        ["code-1", 2],
      ],
    );
    assert.ok(response.body.data.shares.every((share) => share.ownerPrefix.length > 0));
    for (const statement of spy.statements) {
      assert.doesNotMatch(statement.sql, HEAVY_COLUMNS, statement.sql);
    }
  });
});
