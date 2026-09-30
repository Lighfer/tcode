import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import { callAdmin, createAdminTestHub } from "./adminFixtures.js";
import { listenOnAddress, type TestHub } from "./helpers.js";
import {
  createShareClient,
  deviceToken,
  loadShareModules,
  markdownArtifact,
  prepareShare,
  publishPrepared,
  type ShareModules,
  type ShareRecord,
} from "./shareFixtures.js";

interface ShareListItem {
  code: string;
  title: string;
  accessMode: string;
  uploadedArtifacts: number;
  expiresAt: number;
  ownerPrefix: string;
}

describe("分享管理", () => {
  let modules: ShareModules;
  let testHub: TestHub;
  let origin: string;
  let closeServer: () => Promise<void>;
  const owner = deviceToken("admin-share-owner");

  before(async () => {
    modules = await loadShareModules();
  });

  beforeEach(async () => {
    testHub = await createAdminTestHub();
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
  });

  afterEach(async () => {
    await closeServer();
    await testHub.dispose();
  });

  const publish = (title = "管理台分享"): Promise<ShareRecord> =>
    publishPrepared(
      createShareClient(modules, origin, owner),
      prepareShare(modules, {
        accessMode: "public_importable",
        artifacts: [markdownArtifact("doc", "# 文档")],
        title,
      }),
    );

  it("列出有效分享，所有者只显示摘要前 8 位", async () => {
    const share = await publish();
    const record = testHub.hub.shares.findByCode(share.share_code)!;

    const result = await callAdmin<{ shares: ShareListItem[] }>(testHub, "GET", "/shares");
    assert.equal(result.status, 200);
    const [item] = result.body.data.shares;
    assert.equal(item?.code, share.share_code);
    assert.equal(item?.title, "管理台分享");
    assert.equal(item?.accessMode, "public_importable");
    assert.equal(item?.uploadedArtifacts, 1);
    assert.equal(item?.ownerPrefix, record.ownerId.slice(0, 8));
    assert.ok((item?.expiresAt ?? 0) > Date.now());
    assert.ok(!JSON.stringify(result.body).includes(record.ownerId));
  });

  it("撤销分享删除记录与附件目录，重复撤销返回 404", async () => {
    const share = await publish();
    const shareId = testHub.hub.shares.findByCode(share.share_code)!.id;
    assert.equal(existsSync(join(testHub.hub.paths.sharesDir, shareId)), true);

    const revoked = await callAdmin<{ removed: boolean }>(
      testHub,
      "DELETE",
      `/shares/${encodeURIComponent(share.share_code)}`,
    );
    assert.equal(revoked.status, 200);
    assert.equal(existsSync(join(testHub.hub.paths.sharesDir, shareId)), false);
    const listed = await callAdmin<{ shares: unknown[] }>(testHub, "GET", "/shares");
    assert.deepEqual(listed.body.data.shares, []);
    const again = await callAdmin(
      testHub,
      "DELETE",
      `/shares/${encodeURIComponent(share.share_code)}`,
    );
    assert.equal(again.status, 404);
  });

  it("清理只删除已过期的分享并返回数量", async () => {
    const kept = await publish("保留");
    const expired = await publish("过期");
    testHub.hub.db
      .prepare("UPDATE shares SET expires_at = 1 WHERE code = ?")
      .run(expired.share_code);

    const result = await callAdmin<{ purged: number }>(testHub, "POST", "/shares/gc");
    assert.equal(result.status, 200);
    assert.equal(result.body.data.purged, 1);
    const listed = await callAdmin<{ shares: ShareListItem[] }>(testHub, "GET", "/shares");
    assert.deepEqual(
      listed.body.data.shares.map((share) => share.code),
      [kept.share_code],
    );
  });
});
