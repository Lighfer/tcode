import assert from "node:assert/strict";
import { afterEach, before, describe, it, mock } from "node:test";
import { listenOnAddress, type TestHub } from "./helpers.js";
import { createTestHub } from "./helpers.js";
import {
  artifactForm,
  deviceToken,
  loadShareModules,
  markdownArtifact,
  prepareShare,
  rawShareRequest,
  sha256Hex,
  type SampleArtifact,
  type ShareModules,
} from "./shareFixtures.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const owner = deviceToken("contract-owner");

describe("分享契约：请求 ID、结构化拒绝与附件访问剩余时限", () => {
  let modules: ShareModules;
  let testHub: TestHub | undefined;
  let origin: string;
  let closeServer: (() => Promise<void>) | undefined;

  before(async () => {
    modules = await loadShareModules();
  });

  afterEach(async () => {
    mock.timers.reset();
    await closeServer?.();
    closeServer = undefined;
    await testHub?.dispose();
    testHub = undefined;
  });

  const start = async (): Promise<void> => {
    testHub = await createTestHub();
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
  };

  const publish = async (
    options: {
      artifacts?: SampleArtifact[];
      ttlMs?: number;
    } = {},
  ) => {
    const prepared = prepareShare(modules, {
      accessMode: "public_importable",
      artifacts: options.artifacts,
    });
    const prep = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: {
        ...prepared.preparation,
        ...(options.ttlMs === undefined ? {} : { ttl_ms: options.ttlMs }),
      },
    });
    assert.equal(prep.status, 200);
    const preparationId = (prep.body.data as { preparation_id: string }).preparation_id;
    for (const artifact of prepared.artifacts) {
      const uploaded = await rawShareRequest(
        origin,
        `/shares/preparations/${preparationId}/artifacts`,
        {
          token: owner,
          form: artifactForm(artifact.descriptor, new Uint8Array(artifact.bytes)),
        },
      );
      assert.equal(uploaded.status, 200);
    }
    const confirmed = await rawShareRequest(
      origin,
      `/shares/preparations/${preparationId}/confirm`,
      { token: owner, json: prepared.confirmRequest },
    );
    assert.equal(confirmed.status, 200);
    return {
      preparationId,
      prepared,
      share: confirmed.body.data as {
        share_code: string;
        share_url: string;
        expires_at: number;
      },
    };
  };

  it("响应回写 x-request-id，错误信封携带同一 logid 与固定 schema 的 rejection", async () => {
    await start();

    const reused = await rawShareRequest(origin, "/shares/capabilities", {
      token: owner,
      headers: { "x-request-id": "client-req-123" },
    });
    assert.equal(reused.status, 200);
    assert.equal(reused.headers.get("x-request-id"), "client-req-123");

    const generated = await rawShareRequest(origin, "/shares/capabilities", {
      token: owner,
      headers: { "x-request-id": "invalid id!" },
    });
    assert.equal(generated.status, 200);
    const generatedId = generated.headers.get("x-request-id");
    assert.match(
      generatedId ?? "",
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu,
    );

    const missing = await rawShareRequest(origin, "/shares/no-such-code/preview");
    assert.equal(missing.status, 404);
    assert.equal(missing.body.logid, missing.headers.get("x-request-id"));

    const artifact = markdownArtifact("doc", "# 文档");
    const prepared = prepareShare(modules, {
      accessMode: "private",
      artifacts: [artifact],
    });
    const prep = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      json: prepared.preparation,
    });
    assert.equal(prep.status, 200);
    const preparationId = (prep.body.data as { preparation_id: string }).preparation_id;

    const unsupported = await rawShareRequest(
      origin,
      `/shares/preparations/${preparationId}/artifacts`,
      {
        token: owner,
        form: artifactForm(
          {
            ...artifact.descriptor,
            artifact_id: "art-doc",
            artifact_type: "image",
            extension: "svg",
            mime_type: "image/svg+xml",
          },
          new Uint8Array(artifact.bytes),
        ),
      },
    );
    assert.equal(unsupported.status, 400);
    assert.equal(unsupported.body.code, 3208);
    assert.equal(unsupported.body.logid, unsupported.headers.get("x-request-id"));
    assert.deepEqual(unsupported.body.data, {
      rule: "artifact_type_not_allowed",
      field: "artifact_type",
      artifact_id: "art-doc",
      product_turn_id: "pt-1",
      next_step: "deselect_turn",
      retryable: false,
    });

    const sizeMismatch = await rawShareRequest(
      origin,
      `/shares/preparations/${preparationId}/artifacts`,
      {
        token: owner,
        form: artifactForm(
          { ...artifact.descriptor, size_bytes: artifact.bytes.length + 5 },
          new Uint8Array(artifact.bytes),
        ),
      },
    );
    assert.equal(sizeMismatch.status, 400);
    assert.equal(sizeMismatch.body.code, 3210);
    assert.deepEqual(sizeMismatch.body.data, {
      rule: "artifact_size_mismatch",
      field: "file",
      artifact_id: "art-doc",
      product_turn_id: "pt-1",
      actual: artifact.bytes.length,
      limit: artifact.bytes.length + 5,
      next_step: "check_file",
      retryable: true,
    });

    const shaMismatch = await rawShareRequest(
      origin,
      `/shares/preparations/${preparationId}/artifacts`,
      {
        token: owner,
        form: artifactForm(
          { ...artifact.descriptor, sha256: sha256Hex("tampered") },
          new Uint8Array(artifact.bytes),
        ),
      },
    );
    assert.equal(shaMismatch.status, 400);
    assert.deepEqual(shaMismatch.body.data, {
      rule: "artifact_sha256_mismatch",
      field: "sha256",
      artifact_id: "art-doc",
      product_turn_id: "pt-1",
      next_step: "check_file",
      retryable: true,
    });

    const disclosure = await rawShareRequest(
      origin,
      `/shares/preparations/${preparationId}/confirm`,
      {
        token: owner,
        json: { ...prepared.confirmRequest, disclosure_confirmation: {} },
      },
    );
    assert.equal(disclosure.status, 400);
    assert.equal(disclosure.body.code, 3206);
    assert.deepEqual(disclosure.body.data, {
      rule: "disclosure_required",
      next_step: "confirm_disclosure",
      retryable: false,
    });

    // 未上传附件直接确认：指出缺少上传且可重试。
    const missingUpload = await rawShareRequest(
      origin,
      `/shares/preparations/${preparationId}/confirm`,
      { token: owner, json: prepared.confirmRequest },
    );
    assert.equal(missingUpload.status, 400);
    assert.equal(missingUpload.body.code, 3210);
    assert.deepEqual(missingUpload.body.data, {
      rule: "artifact_upload_missing",
      field: "artifact_count",
      actual: 0,
      limit: 1,
      next_step: "retry",
      retryable: true,
    });

    const tooLarge = await rawShareRequest(origin, "/shares/preparations", {
      token: owner,
      rawBody: JSON.stringify({ padding: "x".repeat(70 * 1024) }),
    });
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.body.code, 3209);
    assert.equal(tooLarge.body.logid, tooLarge.headers.get("x-request-id"));
  });

  it("管理列表/单条响应下发按真实签名 TTL 计算的 artifact_url_max_ttl_seconds", async () => {
    await start();
    mock.timers.enable({ apis: ["Date"], now: 1_700_000_000_000 });
    const t0 = Date.now();
    const withArtifact = await publish({
      artifacts: [markdownArtifact("doc", "# 文档")],
      ttlMs: 2 * HOUR_MS,
    });
    const withoutArtifact = await publish({ ttlMs: 2 * HOUR_MS });

    const listMine = async (token = owner) => rawShareRequest(origin, "/shares/mine", { token });
    const itemOf = async (shareId: string) => {
      const result = await listMine();
      assert.equal(result.status, 200);
      return (
        result.body.data as {
          items: Array<{
            share_id: string;
            expires_at: number;
            artifact_url_max_ttl_seconds?: number;
          }>;
        }
      ).items.find((item) => item.share_id === shareId);
    };

    const initialWith = await itemOf(withArtifact.preparationId);
    const initialWithout = await itemOf(withoutArtifact.preparationId);
    assert.equal(initialWith?.artifact_url_max_ttl_seconds, 3600);
    assert.equal(initialWithout?.artifact_url_max_ttl_seconds, 0);

    // 与此刻真实签发的预览地址 TTL 同源。
    const preview = await rawShareRequest(
      origin,
      `/shares/${withArtifact.share.share_code}/preview`,
    );
    assert.equal(preview.status, 200);
    const urlExpiresAt = (preview.body.data as { artifacts: Array<{ url_expires_at: number }> })
      .artifacts[0]!.url_expires_at;
    assert.equal(initialWith?.artifact_url_max_ttl_seconds, (urlExpiresAt - Date.now()) / 1000);

    // 剩余有效期短于签名 TTL 时按分享剩余时间衰减。
    mock.timers.tick(90 * 60 * 1000);
    const nearExpiry = await itemOf(withArtifact.preparationId);
    assert.equal(nearExpiry?.artifact_url_max_ttl_seconds, 30 * 60);

    const patched = await rawShareRequest(origin, `/shares/mine/${withArtifact.preparationId}`, {
      method: "PATCH",
      token: owner,
      json: { ttl_ms: 7 * DAY_MS },
    });
    assert.equal(patched.status, 200);
    assert.equal(
      (patched.body.data as { artifact_url_max_ttl_seconds: number }).artifact_url_max_ttl_seconds,
      3600,
    );

    const patchedWithout = await rawShareRequest(
      origin,
      `/shares/mine/${withoutArtifact.preparationId}`,
      { method: "PATCH", token: owner, json: { ttl_ms: 7 * DAY_MS } },
    );
    assert.equal(
      (patchedWithout.body.data as { artifact_url_max_ttl_seconds: number })
        .artifact_url_max_ttl_seconds,
      0,
    );

    const revoked = await rawShareRequest(
      origin,
      `/shares/mine/${withArtifact.preparationId}/revoke`,
      { method: "POST", token: owner },
    );
    assert.equal(revoked.status, 200);
    assert.equal(
      (revoked.body.data as { artifact_url_max_ttl_seconds: number }).artifact_url_max_ttl_seconds,
      0,
    );

    // 恢复后按剩余有效期重新计算（7 天分享，签名 TTL 1 小时）。
    const restored = await rawShareRequest(
      origin,
      `/shares/mine/${withArtifact.preparationId}/restore`,
      { method: "POST", token: owner },
    );
    assert.equal(restored.status, 200);
    assert.equal(
      (restored.body.data as { artifact_url_max_ttl_seconds: number }).artifact_url_max_ttl_seconds,
      3600,
    );

    mock.timers.tick(7 * DAY_MS + 1);
    const expiredList = await listMine();
    assert.equal(expiredList.status, 200);
    assert.deepEqual((expiredList.body.data as { items: unknown[] }).items, []);

    // 画面上限：分享剩余 200 秒且 TTL 1 小时，向上取整为 200 秒。
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: t0 });
    const shortLived = await publish({
      artifacts: [markdownArtifact("short", "短有效期")],
      ttlMs: HOUR_MS,
    });
    mock.timers.tick(HOUR_MS - 200_500);
    const shortItem = await itemOf(shortLived.preparationId);
    assert.equal(shortItem?.artifact_url_max_ttl_seconds, 201);
  });
});
