import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, before, describe, it, mock } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { runCliCommand } from "../src/cli/index.js";
import { createHubApp } from "../src/http/app.js";
import { openDatabase } from "../src/store/database.js";
import { ShareStore } from "../src/store/shares.js";
import { callAdmin, createAdminTestHub } from "./adminFixtures.js";
import { listenOnAddress, type TestHub } from "./helpers.js";
import { queryPlanLines, spyOnStatements } from "./statementSpy.js";
import {
  deviceToken,
  loadShareModules,
  markdownArtifact,
  prepareShare,
  rawShareRequest,
  type AccessMode,
  type SampleArtifact,
  type ShareModules,
} from "./shareFixtures.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const owner = deviceToken("manage-owner");
const stranger = deviceToken("manage-stranger");

/** 与 ZCode v3.18.2 客户端 `packages/shared/src/conversation-share.ts` 对齐的入站校验 schema。 */
const upstreamCapabilitiesSchema = z.object({
  ttl_ms: z.number().int().positive(),
  min_ttl_ms: z.number().int().positive(),
  max_ttl_ms: z.number().int().positive(),
  schema_version: z.literal(1),
  access_modes: z.array(z.enum(["private", "public_readonly", "public_importable"])),
});

const upstreamManagedItemSchema = z.object({
  share_id: z.string().trim().min(1),
  share_code: z.string().trim().min(1),
  share_url: z.string().url(),
  title: z.string(),
  access_mode: z.enum(["private", "public_readonly", "public_importable"]),
  status: z.enum(["active", "revoked"]),
  created_at: z.number().int().nonnegative(),
  expires_at: z.number().int().nonnegative(),
  source_session_id: z.string().min(1).optional(),
});

const upstreamManagedListSchema = z.object({
  items: z.array(upstreamManagedItemSchema),
  next_cursor: z.string().min(1).optional(),
});

describe("分享有效期与设备自助管理（/shares/mine）", () => {
  let modules: ShareModules;
  let testHub: TestHub | undefined;
  let origin: string;
  let closeServer: (() => Promise<void>) | undefined;

  before(async () => {
    modules = await loadShareModules();
  });

  afterEach(async () => {
    mock.timers.reset();
    mock.restoreAll();
    await closeServer?.();
    closeServer = undefined;
    await testHub?.dispose();
    testHub = undefined;
  });

  const start = async (env: NodeJS.ProcessEnv = {}): Promise<void> => {
    testHub = await createAdminTestHub(env);
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
  };

  const uploadArtifactRequest = (
    preparationId: string,
    token: string,
    artifact: SampleArtifact,
  ) => {
    const form = new FormData();
    form.set("descriptor", JSON.stringify(artifact.descriptor));
    form.set(
      "file",
      new Blob([new Uint8Array(artifact.bytes)], { type: artifact.descriptor.mime_type }),
      artifact.descriptor.display_name,
    );
    return fetch(`${origin}/api/v1/shares/preparations/${preparationId}/artifacts`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
  };

  const publishWithExtras = async (
    options: {
      token?: string;
      accessMode?: AccessMode;
      title?: string;
      clientRequestId?: string;
      ttlMs?: number;
      sourceSessionId?: string;
      artifacts?: SampleArtifact[];
      remoteAddress?: string;
    } = {},
  ) => {
    const token = options.token ?? owner;
    const prepared = prepareShare(modules, {
      accessMode: options.accessMode ?? "public_importable",
      title: options.title ?? "分享管理测试",
      clientRequestId: options.clientRequestId,
      artifacts: options.artifacts,
    });
    const body = {
      ...prepared.preparation,
      ...(options.ttlMs !== undefined ? { ttl_ms: options.ttlMs } : {}),
      ...(options.sourceSessionId !== undefined
        ? { source_session_id: options.sourceSessionId }
        : {}),
    };
    const prepResp = await testHub!.app.request(
      `${origin}/api/v1/shares/preparations`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
      options.remoteAddress
        ? { incoming: { socket: { remoteAddress: options.remoteAddress } } }
        : undefined,
    );
    assert.equal(prepResp.status, 200);
    const prepJson = (await prepResp.json()) as {
      data: { preparation_id: string; expires_at: number };
    };
    for (const artifact of prepared.artifacts) {
      const form = new FormData();
      form.set("descriptor", JSON.stringify(artifact.descriptor));
      form.set(
        "file",
        new Blob([new Uint8Array(artifact.bytes)], { type: artifact.descriptor.mime_type }),
        artifact.descriptor.display_name,
      );
      const up = await fetch(
        `${origin}/api/v1/shares/preparations/${prepJson.data.preparation_id}/artifacts`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
          body: form,
        },
      );
      assert.equal(up.status, 200);
    }
    const confirm = await rawShareRequest(
      origin,
      `/shares/preparations/${prepJson.data.preparation_id}/confirm`,
      { token, json: prepared.confirmRequest },
    );
    assert.equal(confirm.status, 200);
    return {
      preparationId: prepJson.data.preparation_id,
      preparationExpiresAt: prepJson.data.expires_at,
      preparationBody: body,
      confirmRequest: prepared.confirmRequest,
      share: confirm.body.data as {
        share_code: string;
        share_url: string;
        access_mode: AccessMode;
        expires_at: number;
      },
    };
  };

  it("capabilities 返回 min_ttl_ms 与 max_ttl_ms 且满足预设与默认有效期约束", async () => {
    await start();
    const res = await rawShareRequest(origin, "/shares/capabilities", { token: owner });
    assert.equal(res.status, 200);
    const caps = upstreamCapabilitiesSchema.parse(res.body.data);
    assert.equal(caps.min_ttl_ms, HOUR_MS);
    assert.equal(caps.max_ttl_ms, 30 * DAY_MS);
    assert.equal(caps.ttl_ms, 30 * DAY_MS);
    for (const preset of [HOUR_MS, DAY_MS, 7 * DAY_MS, 30 * DAY_MS]) {
      assert.ok(preset >= caps.min_ttl_ms && preset <= caps.max_ttl_ms);
    }
    await closeServer?.();
    await testHub?.dispose();

    // 当配置的默认天数短于 1 小时（如测试环境 0.01 天 = 864000 ms）时，仍满足 min_ttl_ms <= ttl_ms <= max_ttl_ms。
    await start({ HUB_SHARE_TTL_DAYS: "0.01" });
    const shortRes = await rawShareRequest(origin, "/shares/capabilities", { token: owner });
    assert.equal(shortRes.status, 200);
    const shortCaps = upstreamCapabilitiesSchema.parse(shortRes.body.data);
    assert.ok(shortCaps.min_ttl_ms <= shortCaps.ttl_ms);
    assert.ok(shortCaps.ttl_ms <= shortCaps.max_ttl_ms);
    assert.equal(shortCaps.max_ttl_ms, 30 * DAY_MS);
  });

  it("preparations 与 confirm 支持可选 ttl_ms 与 source_session_id，越界与幂等冲突按契约拒绝", async () => {
    await start();
    const t0 = 1_700_000_000_000;
    mock.timers.enable({ apis: ["Date"], now: t0 });

    const created = await publishWithExtras({
      ttlMs: HOUR_MS,
      sourceSessionId: "  sess-abc-123  ",
      clientRequestId: "req-ttl-1",
      remoteAddress: "10.20.30.40",
    });
    // 准备阶段仍是 24 小时期限，确认后才按所选 ttl_ms（1 小时）起算到期时间。
    assert.equal(created.preparationExpiresAt, t0 + 24 * HOUR_MS);
    assert.equal(created.share.expires_at, t0 + HOUR_MS);

    // 公开预览与导入绝不返回 source_session_id 与 publisherIp。
    const preview = await rawShareRequest(origin, `/shares/${created.share.share_code}/preview`);
    assert.equal(preview.status, 200);
    const previewText = JSON.stringify(preview.body.data);
    assert.doesNotMatch(previewText, /source_session_id|sess-abc-123|10\.20\.30\.40|publisher/iu);

    const cont = await rawShareRequest(origin, `/shares/${created.share.share_code}/continuation`, {
      json: { schema_version: 1, client_request_id: "cont-1" },
    });
    assert.equal(cont.status, 200);
    assert.doesNotMatch(
      JSON.stringify(cont.body.data),
      /source_session_id|sess-abc-123|10\.20\.30\.40|publisher/iu,
    );

    // 同一 client_request_id 携带不同 ttl_ms 或 source_session_id 重放返回 400 / 3204。
    const mismatchTtl = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: { ...created.preparationBody, ttl_ms: DAY_MS },
    });
    assert.equal(mismatchTtl.status, 400);
    assert.equal(mismatchTtl.body.code, 3204);

    const mismatchSession = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: { ...created.preparationBody, source_session_id: "sess-other" },
    });
    assert.equal(mismatchSession.status, 400);
    assert.equal(mismatchSession.body.code, 3204);

    // 相同请求幂等重放成功返回已确认记录。
    const replay = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: created.preparationBody,
    });
    assert.equal(replay.status, 200);
    assert.deepEqual((replay.body.data as { share: unknown }).share, created.share);

    // 非法 ttl_ms 与 source_session_id 返回 400 / 3203。
    const basePrep = prepareShare(modules, { accessMode: "private" }).preparation;
    for (const invalid of [
      { ttl_ms: HOUR_MS - 1 },
      { ttl_ms: 30 * DAY_MS + 1 },
      { ttl_ms: 0 },
      { ttl_ms: -1000 },
      { ttl_ms: 3600000.5 },
      { source_session_id: "   " },
      { source_session_id: "s".repeat(129) },
    ]) {
      const bad = await rawShareRequest(origin, "/shares/preparations", {
        token: owner,
        json: { ...basePrep, ...invalid },
      });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.code, 3203);
    }
  });

  it("未携带令牌或令牌无效时 /shares/mine* 全部返回 401 / 3201", async () => {
    await start();
    const published = await publishWithExtras();
    const id = published.preparationId;
    for (const badToken of [null, "short", "x".repeat(31)]) {
      for (const req of [
        rawShareRequest(origin, "/shares/mine", { token: badToken }),
        rawShareRequest(origin, `/shares/mine/${id}`, {
          method: "PATCH",
          token: badToken,
          json: { access_mode: "private" },
        }),
        rawShareRequest(origin, `/shares/mine/${id}/revoke`, { method: "POST", token: badToken }),
        rawShareRequest(origin, `/shares/mine/${id}/restore`, { method: "POST", token: badToken }),
        rawShareRequest(origin, `/shares/mine/${id}`, { method: "DELETE", token: badToken }),
      ]) {
        const res = await req;
        assert.equal(res.status, 401);
        assert.equal(res.body.code, 3201);
      }
    }
  });

  it("GET /shares/mine 分页、过滤准备中与已过期、省略空 source_session_id、绝不返回 publisherIp 且命中覆盖索引", async () => {
    await start();
    const t0 = 1_700_000_000_000;
    mock.timers.enable({ apis: ["Date"], now: t0 });

    // 发布 5 条：其中第 2、3 条同一毫秒确认，验证 (confirmed_at DESC, id DESC) 并列分页稳定性。
    const s1 = await publishWithExtras({
      title: "第一条",
      ttlMs: 7 * DAY_MS,
      remoteAddress: "10.1.1.1",
    });
    mock.timers.tick(100);
    const s2 = await publishWithExtras({
      title: "第二条-同刻A",
      sourceSessionId: "sess-2",
      remoteAddress: "10.1.1.2",
    });
    const s3 = await publishWithExtras({
      title: "第三条-同刻B",
      sourceSessionId: "sess-3",
      remoteAddress: "10.1.1.3",
    });
    mock.timers.tick(100);
    const s4 = await publishWithExtras({
      title: "第四条-短命",
      ttlMs: HOUR_MS,
    });
    mock.timers.tick(100);
    const s5 = await publishWithExtras({
      title: "第五条-最新",
      accessMode: "private",
    });

    // 另一设备发布一条，不能出现在 owner 列表。
    await publishWithExtras({ token: stranger, title: "他人分享" });

    // 仍处于 preparing 状态的草稿，不能出现在 /shares/mine。
    const draftPrep = prepareShare(modules, { accessMode: "private", title: "未确认草稿" });
    await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: draftPrep.preparation,
    });

    // 快进让 s4（1 小时）过期，其余仍有效。
    mock.timers.tick(HOUR_MS + 1);

    // 验证 EXPLAIN QUERY PLAN 命中覆盖索引 shares_owner_mine，无回表、无临时排序。
    const spy = spyOnStatements(testHub!.hub.db);
    const spiedApp = createHubApp({
      ...testHub!.hub,
      db: spy.db,
      shares: new ShareStore(spy.db),
    });

    const page1Http = await spiedApp.request("http://hub.test/api/v1/shares/mine?limit=2", {
      headers: { authorization: `Bearer ${owner}` },
    });
    assert.equal(page1Http.status, 200);
    const page1Json = (await page1Http.json()) as { data: unknown };
    const page1 = upstreamManagedListSchema.parse(page1Json.data);
    assert.equal(page1.items.length, 2);
    assert.ok(page1.next_cursor);

    const page2Http = await spiedApp.request(
      `http://hub.test/api/v1/shares/mine?limit=2&cursor=${encodeURIComponent(page1.next_cursor!)}`,
      { headers: { authorization: `Bearer ${owner}` } },
    );
    assert.equal(page2Http.status, 200);
    const page2Json = (await page2Http.json()) as { data: unknown };
    const page2 = upstreamManagedListSchema.parse(page2Json.data);
    assert.equal(page2.items.length, 2);
    assert.equal(page2.next_cursor, undefined);
    assert.equal("next_cursor" in (page2Json.data as Record<string, unknown>), false);

    // 每页两次查询：列表命中 COVERING INDEX shares_owner_mine，附件存在性批量查询命中主键索引。
    const listStatements = spy.statements.filter((stmt) => stmt.sql.includes("FROM shares"));
    const artifactStatements = spy.statements.filter((stmt) =>
      stmt.sql.includes("FROM share_artifacts"),
    );
    assert.equal(listStatements.length, 2);
    assert.equal(artifactStatements.length, 2);
    for (const stmt of listStatements) {
      const plan = queryPlanLines(testHub!.hub.db, stmt);
      assert.equal(plan.length, 1, plan.join("\n"));
      assert.match(plan[0]!, /^SEARCH shares USING COVERING INDEX shares_owner_mine/u);
      assert.ok(plan.every((line) => !/USE TEMP B-TREE/u.test(line)));
    }
    for (const stmt of artifactStatements) {
      const plan = queryPlanLines(testHub!.hub.db, stmt);
      assert.equal(plan.length, 1, plan.join("\n"));
      assert.match(plan[0]!, /^SEARCH share_artifacts USING COVERING INDEX/u);
      assert.ok(plan.every((line) => !/USE TEMP B-TREE/u.test(line)));
    }

    const allIds = [...page1.items, ...page2.items].map((item) => item.share_id);
    const expectedSameTickOrder = [s2.preparationId, s3.preparationId].sort((a, b) =>
      b.localeCompare(a),
    );
    assert.deepEqual(allIds, [s5.preparationId, ...expectedSameTickOrder, s1.preparationId]);
    assert.equal(allIds.includes(s4.preparationId), false);

    // 验证无 source_session_id 时省略该键、绝不出现 publisherIp。
    const rawItemsText = JSON.stringify([page1Json.data, page2Json.data]);
    assert.doesNotMatch(rawItemsText, /publisher|10\.1\.1\./iu);
    const firstItemRaw = (page1Json.data as { items: Array<Record<string, unknown>> }).items[0]!;
    assert.equal("source_session_id" in firstItemRaw, false);
    const secondItem = page1.items[1]!;
    assert.ok(
      secondItem.source_session_id === "sess-2" || secondItem.source_session_id === "sess-3",
    );

    // 非法分页参数返回 400 / 3203。
    for (const badQuery of [
      "/shares/mine?limit=0",
      "/shares/mine?limit=101",
      "/shares/mine?limit=abc",
      "/shares/mine?cursor=not_valid_base64!!!",
      `/shares/mine?cursor=${Buffer.from('{"bad":1}').toString("base64url")}`,
    ]) {
      const bad = await rawShareRequest(origin, badQuery, { token: owner });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.code, 3203);
    }
  });

  it("PATCH /shares/mine/:id 可改访问模式与重新计算有效期，保留制备幂等性", async () => {
    await start();
    const t0 = 1_700_000_000_000;
    mock.timers.enable({ apis: ["Date"], now: t0 });
    const published = await publishWithExtras({
      accessMode: "private",
      ttlMs: HOUR_MS,
      clientRequestId: "req-patch-replay",
      remoteAddress: "10.2.3.4",
    });
    const id = published.preparationId;

    mock.timers.tick(30 * 60 * 1000);
    const t1 = Date.now();
    // 仅修改有效期时，原制备请求带原 ttl_ms 重放依然幂等成功（shares.ttl_ms 保持不变）。
    const extended = await rawShareRequest(origin, `/shares/mine/${id}`, {
      method: "PATCH",
      token: owner,
      json: { ttl_ms: 7 * DAY_MS },
    });
    assert.equal(extended.status, 200);
    assert.doesNotMatch(JSON.stringify(extended.body.data), /publisher|10\.2\.3\.4/iu);
    const extendedItem = upstreamManagedItemSchema.parse(extended.body.data);
    assert.equal(extendedItem.access_mode, "private");
    assert.equal(extendedItem.expires_at, t1 + 7 * DAY_MS);

    const replay = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: published.preparationBody,
    });
    assert.equal(replay.status, 200);

    // 再同时修改访问模式与有效期：公开可导入立刻生效。
    const patched = await rawShareRequest(origin, `/shares/mine/${id}`, {
      method: "PATCH",
      token: owner,
      json: { access_mode: "public_importable", ttl_ms: 7 * DAY_MS },
    });
    assert.equal(patched.status, 200);
    const item = upstreamManagedItemSchema.parse(patched.body.data);
    assert.equal(item.access_mode, "public_importable");
    assert.equal(item.expires_at, t1 + 7 * DAY_MS);

    // 修改后的权限立刻生效（匿名也可预览）。
    const preview = await rawShareRequest(origin, `/shares/${item.share_code}/preview`);
    assert.equal(preview.status, 200);

    // 修改 access_mode 后再拿旧 access_mode 重放会因当前模式不同而报 3204。
    const replayAfterModeChange = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: published.preparationBody,
    });
    assert.equal(replayAfterModeChange.status, 400);
    assert.equal(replayAfterModeChange.body.code, 3204);

    // 非法 PATCH 请求返回 400 / 3203。
    for (const badBody of [
      {},
      { access_mode: "private", extra: true },
      { ttl_ms: HOUR_MS - 1 },
      { ttl_ms: 30 * DAY_MS + 1 },
    ]) {
      const bad = await rawShareRequest(origin, `/shares/mine/${id}`, {
        method: "PATCH",
        token: owner,
        json: badBody,
      });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.code, 3203);
    }

    // 非所有者返回 404 / 3211，过期后所有者返回 410 / 3212。
    const byStranger = await rawShareRequest(origin, `/shares/mine/${id}`, {
      method: "PATCH",
      token: stranger,
      json: { access_mode: "private" },
    });
    assert.equal(byStranger.status, 404);
    assert.equal(byStranger.body.code, 3211);

    mock.timers.tick(7 * DAY_MS + 1);
    const afterExpire = await rawShareRequest(origin, `/shares/mine/${id}`, {
      method: "PATCH",
      token: owner,
      json: { ttl_ms: DAY_MS },
    });
    assert.equal(afterExpire.status, 410);
    assert.equal(afterExpire.body.code, 3212);
  });

  it("revoke / restore 幂等、返回 410/3218 且私有访问矩阵不泄露、管理台可识别已撤销状态", async () => {
    await start();
    const t0 = 1_700_000_000_000;
    mock.timers.enable({ apis: ["Date"], now: t0 });

    const pub = await publishWithExtras({
      accessMode: "public_importable",
      ttlMs: 7 * DAY_MS,
      artifacts: [markdownArtifact("note", "# 附件正文")],
      clientRequestId: "req-revoke-pub",
      remoteAddress: "10.9.8.7",
    });
    const priv = await publishWithExtras({
      accessMode: "private",
      ttlMs: 7 * DAY_MS,
      clientRequestId: "req-revoke-priv",
    });

    // 先取得有效附件签名下载地址。
    const previewBefore = await rawShareRequest(origin, `/shares/${pub.share.share_code}/preview`);
    assert.equal(previewBefore.status, 200);
    const artifactUrl = (previewBefore.body.data as { artifacts: Array<{ url: string }> })
      .artifacts[0]!.url;

    // 首次撤销与重复撤销幂等。
    const rev1 = await rawShareRequest(origin, `/shares/mine/${pub.preparationId}/revoke`, {
      method: "POST",
      token: owner,
    });
    assert.equal(rev1.status, 200);
    const revItem1 = upstreamManagedItemSchema.parse(rev1.body.data);
    assert.equal(revItem1.status, "revoked");
    const revokedAtFirst = testHub!.hub.shares.findSummaryById(pub.preparationId)!.revokedAt;
    assert.ok(revokedAtFirst !== null);

    mock.timers.tick(10_000);
    const rev2 = await rawShareRequest(origin, `/shares/mine/${pub.preparationId}/revoke`, {
      method: "POST",
      token: owner,
    });
    assert.equal(rev2.status, 200);
    assert.equal(testHub!.hub.shares.findSummaryById(pub.preparationId)!.revokedAt, revokedAtFirst);

    // 撤销后 /shares/mine 仍列出（status='revoked'），而公开预览/导入/下载附件均返回 410 / 3218。
    const listRevoked = await rawShareRequest(origin, "/shares/mine", { token: owner });
    assert.equal(listRevoked.status, 200);
    const listedPub = upstreamManagedListSchema
      .parse(listRevoked.body.data)
      .items.find((item) => item.share_id === pub.preparationId);
    assert.equal(listedPub?.status, "revoked");

    for (const res of [
      await rawShareRequest(origin, `/shares/${pub.share.share_code}/preview`),
      await rawShareRequest(origin, `/shares/${pub.share.share_code}/continuation`, {
        json: { schema_version: 1, client_request_id: "c-rev" },
      }),
    ]) {
      assert.equal(res.status, 410);
      assert.equal(res.body.code, 3218);
    }
    const dlRevoked = await fetch(artifactUrl);
    assert.equal(dlRevoked.status, 410);
    assert.equal(((await dlRevoked.json()) as { code: number }).code, 3218);

    // 已撤销分享的制备/附件上传/确认幂等键重放均返回 410 / 3218。
    const prepReplayRevoked = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: pub.preparationBody,
    });
    assert.equal(prepReplayRevoked.status, 410);
    assert.equal(prepReplayRevoked.body.code, 3218);
    const revokedArtifact = markdownArtifact("note", "# 附件正文");
    const artifactReplayRevoked = await uploadArtifactRequest(
      pub.preparationId,
      owner,
      revokedArtifact,
    );
    assert.equal(artifactReplayRevoked.status, 410);
    assert.equal(((await artifactReplayRevoked.json()) as { code: number }).code, 3218);
    const confirmReplayRevoked = await rawShareRequest(
      origin,
      `/shares/preparations/${pub.preparationId}/confirm`,
      { token: owner, json: pub.confirmRequest },
    );
    assert.equal(confirmReplayRevoked.status, 410);
    assert.equal(confirmReplayRevoked.body.code, 3218);

    // 私有分享撤销后对匿名/他人仍不暴露存在性，只有所有者看到 410 / 3218。
    await rawShareRequest(origin, `/shares/mine/${priv.preparationId}/revoke`, {
      method: "POST",
      token: owner,
    });
    const privAnon = await rawShareRequest(origin, `/shares/${priv.share.share_code}/preview`);
    assert.equal(privAnon.status, 401);
    assert.equal(privAnon.body.code, 3213);
    const privStranger = await rawShareRequest(origin, `/shares/${priv.share.share_code}/preview`, {
      token: stranger,
    });
    assert.equal(privStranger.status, 404);
    assert.equal(privStranger.body.code, 3211);
    const privOwner = await rawShareRequest(origin, `/shares/${priv.share.share_code}/preview`, {
      token: owner,
    });
    assert.equal(privOwner.status, 410);
    assert.equal(privOwner.body.code, 3218);

    // 管理接口 GET /admin/api/shares 能看到已撤销记录并带 revokedAt 与 publisherIp，且 CLI 不报错。
    const adminList = await callAdmin<{
      shares: Array<{ code: string; revokedAt: number | null; publisherIp: string | null }>;
    }>(testHub!, "GET", "/shares");
    assert.equal(adminList.status, 200);
    const adminPub = adminList.body.data.shares.find((item) => item.code === pub.share.share_code);
    assert.equal(adminPub?.revokedAt, revokedAtFirst);
    assert.equal(adminPub?.publisherIp, "10.9.8.7");

    const logs: string[] = [];
    mock.method(console, "log", (...args: unknown[]) => logs.push(args.join(" ")));
    await runCliCommand("share", ["list"], testHub!.hub);
    assert.ok(logs.some((line) => line.includes(pub.share.share_code) && line.includes("已撤销")));

    // 恢复分享不改变 expires_at，恢复后重新可预览、导入与下载附件；再次恢复幂等。
    const res1 = await rawShareRequest(origin, `/shares/mine/${pub.preparationId}/restore`, {
      method: "POST",
      token: owner,
    });
    assert.equal(res1.status, 200);
    const restoredItem = upstreamManagedItemSchema.parse(res1.body.data);
    assert.equal(restoredItem.status, "active");
    assert.equal(restoredItem.expires_at, pub.share.expires_at);

    const res2 = await rawShareRequest(origin, `/shares/mine/${pub.preparationId}/restore`, {
      method: "POST",
      token: owner,
    });
    assert.equal(res2.status, 200);
    assert.equal(upstreamManagedItemSchema.parse(res2.body.data).status, "active");

    assert.equal(
      (await rawShareRequest(origin, `/shares/${pub.share.share_code}/preview`)).status,
      200,
    );
    assert.equal((await fetch(artifactUrl)).status, 200);

    // 恢复后不再处于撤销状态，已确认分享上传附件按状态校验返回 400 / 3203。
    const uploadAfterRestore = await uploadArtifactRequest(
      pub.preparationId,
      owner,
      revokedArtifact,
    );
    assert.equal(uploadAfterRestore.status, 400);
    assert.equal(((await uploadAfterRestore.json()) as { code: number }).code, 3203);

    // 非所有者调用 revoke/restore 返回 404 / 3211。
    for (const action of ["revoke", "restore"]) {
      const denied = await rawShareRequest(origin, `/shares/mine/${pub.preparationId}/${action}`, {
        method: "POST",
        token: stranger,
      });
      assert.equal(denied.status, 404);
      assert.equal(denied.body.code, 3211);
    }

    // 过期优先级高于已撤销：撤销后又过期时，预览返回 410 / 3212。
    await rawShareRequest(origin, `/shares/mine/${pub.preparationId}/revoke`, {
      method: "POST",
      token: owner,
    });
    mock.timers.tick(7 * DAY_MS + 1);
    const expiredRevoked = await rawShareRequest(origin, `/shares/${pub.share.share_code}/preview`);
    assert.equal(expiredRevoked.status, 410);
    assert.equal(expiredRevoked.body.code, 3212);
    const restoreExpired = await rawShareRequest(
      origin,
      `/shares/mine/${pub.preparationId}/restore`,
      { method: "POST", token: owner },
    );
    assert.equal(restoreExpired.status, 410);
    assert.equal(restoreExpired.body.code, 3212);
  });

  it("DELETE /shares/mine/:id 永久删除记录与磁盘附件目录，非所有者返回 404 / 3211", async () => {
    await start();
    const published = await publishWithExtras({
      artifacts: [markdownArtifact("del", "待删除")],
      sourceSessionId: "sess-del",
    });
    const shareDir = join(testHub!.hub.paths.sharesDir, published.preparationId);
    assert.equal(existsSync(shareDir), true);

    // 他人无法删除。
    const denied = await rawShareRequest(origin, `/shares/mine/${published.preparationId}`, {
      method: "DELETE",
      token: stranger,
    });
    assert.equal(denied.status, 404);
    assert.equal(denied.body.code, 3211);
    assert.equal(existsSync(shareDir), true);

    // 未确认的准备记录不能通过 /shares/mine 删除。
    const draftPrep = prepareShare(modules, { accessMode: "private" });
    const draftRes = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: draftPrep.preparation,
    });
    const draftId = (draftRes.body.data as { preparation_id: string }).preparation_id;
    const deleteDraft = await rawShareRequest(origin, `/shares/mine/${draftId}`, {
      method: "DELETE",
      token: owner,
    });
    assert.equal(deleteDraft.status, 404);
    assert.equal(deleteDraft.body.code, 3211);

    // 所有者永久删除返回 data: null，磁盘目录、share_artifacts 与记录全部清除。
    const delRes = await rawShareRequest(origin, `/shares/mine/${published.preparationId}`, {
      method: "DELETE",
      token: owner,
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.code, 0);
    assert.equal(delRes.body.data, null);
    assert.equal(existsSync(shareDir), false);
    assert.equal(testHub!.hub.shares.findSummaryById(published.preparationId), undefined);
    assert.deepEqual(testHub!.hub.shares.listArtifacts(published.preparationId), []);

    // 重复删除与后续预览均返回 404 / 3211。
    const delAgain = await rawShareRequest(origin, `/shares/mine/${published.preparationId}`, {
      method: "DELETE",
      token: owner,
    });
    assert.equal(delAgain.status, 404);
    assert.equal(delAgain.body.code, 3211);
    const previewDeleted = await rawShareRequest(
      origin,
      `/shares/${published.share.share_code}/preview`,
    );
    assert.equal(previewDeleted.status, 404);
    assert.equal(previewDeleted.body.code, 3211);
  });

  it("数据库迁移 15：从版本 14 升级保留已有分享且新增列为空，重复打开幂等", async () => {
    await start();
    const legacy = await publishWithExtras({
      title: "v14 遗留分享",
      remoteAddress: "10.5.5.5",
    });
    const databasePath = testHub!.hub.paths.database;
    testHub!.hub.db.close();

    // 回退到结构版本 14（仅有 publisher_ip，尚无迁移 15 的三列与索引）。
    const db14 = new DatabaseSync(databasePath);
    db14.exec(`
      DROP INDEX shares_owner_mine;
      ALTER TABLE shares DROP COLUMN revoked_at;
      ALTER TABLE shares DROP COLUMN source_session_id;
      ALTER TABLE shares DROP COLUMN ttl_ms;
      PRAGMA user_version = 14;
    `);
    db14.close();

    const upgraded = openDatabase(databasePath);
    try {
      const version = (upgraded.prepare("PRAGMA user_version").get() as { user_version: number })
        .user_version;
      assert.equal(version, 15);
      const row = upgraded
        .prepare(
          "SELECT title, publisher_ip, ttl_ms, source_session_id, revoked_at FROM shares WHERE id = ?",
        )
        .get(legacy.preparationId) as {
        title: string;
        publisher_ip: string | null;
        ttl_ms: number | null;
        source_session_id: string | null;
        revoked_at: number | null;
      };
      assert.deepEqual(
        { ...row },
        {
          title: "v14 遗留分享",
          publisher_ip: "10.5.5.5",
          ttl_ms: null,
          source_session_id: null,
          revoked_at: null,
        },
      );
      const indexes = (
        upgraded.prepare("SELECT name FROM pragma_index_list('shares')").all() as Array<{
          name: string;
        }>
      ).map((entry) => entry.name);
      assert.ok(indexes.includes("shares_owner_mine"));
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
      assert.equal(
        (reopened.prepare("PRAGMA user_version").get() as { user_version: number }).user_version,
        15,
      );
    } finally {
      reopened.close();
    }
  });
});
