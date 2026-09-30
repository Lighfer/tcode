import assert from "node:assert/strict";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import { createTestHub, listenOnAddress, type TestHub } from "./helpers.js";
import {
  createShareClient,
  deviceToken,
  expectShareError,
  loadShareModules,
  markdownArtifact,
  prepareShare,
  publishPrepared,
  sha256Hex,
  type ShareModules,
} from "./shareFixtures.js";

describe("客户端契约：真实分享客户端经 Hub 发布、预览与导入", () => {
  let modules: ShareModules;
  let testHub: TestHub;
  let origin: string;
  let closeServer: () => Promise<void>;

  const owner = deviceToken("owner");
  const stranger = deviceToken("stranger");

  before(async () => {
    modules = await loadShareModules();
  });

  beforeEach(async () => {
    testHub = await createTestHub();
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
  });

  afterEach(async () => {
    await closeServer();
    await testHub.dispose();
  });

  const clientFor = (token: string | null) => createShareClient(modules, origin, token);

  it("能力发现返回三种访问模式、允许的附件类型与有效期", async () => {
    const capabilities = await clientFor(owner).getCapabilities();
    assert.deepEqual(capabilities.access_modes, [
      "private",
      "public_readonly",
      "public_importable",
    ]);
    assert.deepEqual(capabilities.allowed_artifacts.map((entry) => entry.type).sort(), [
      "docx",
      "html",
      "image",
      "md",
      "pdf",
      "pptx",
      "text",
      "xlsx",
    ]);
    assert.equal(capabilities.ttl_ms, testHub.hub.config.share.ttlMs);
  });

  it("公开可导入分享：匿名预览、匿名导入并通过客户端摘要复核，附件可凭签名地址下载", async () => {
    const artifact = markdownArtifact("report", "# 报告\n\n内容");
    const prepared = prepareShare(modules, {
      accessMode: "public_importable",
      artifacts: [artifact],
    });
    const share = await publishPrepared(clientFor(owner), prepared);

    assert.equal(share.access_mode, "public_importable");
    assert.equal(share.share_url, `${origin}/cn/share/${share.share_code}`);
    assert.equal(
      modules.shared.localizeConversationShareUrl(share.share_url, "en-US"),
      `${origin}/share/${share.share_code}`,
    );

    const anonymous = clientFor(null);
    const preview = await anonymous.getPreview(share.share_code);
    assert.equal(preview.share.title, "Hub 分享测试");
    assert.deepEqual(preview.rows, prepared.confirmRequest.projection.rows);
    assert.equal(preview.unsupportedRowCount, 0);

    // getContinuation 内部会用客户端自己的实现对服务端回显的原始 rows 与附件描述复核摘要。
    const continuation = await anonymous.getContinuation(share.share_code, {
      schema_version: 1,
      client_request_id: "import-1",
    });
    assert.deepEqual(continuation.rows, prepared.confirmRequest.projection.rows);
    const [downloadable] = continuation.artifacts;
    assert.equal(downloadable?.sha256, artifact.descriptor.sha256);

    const response = await fetch(downloadable!.download_url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/markdown");
    assert.equal(response.headers.get("content-length"), String(artifact.bytes.length));
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("content-security-policy"), "sandbox");
    assert.equal(
      sha256Hex(new Uint8Array(await response.arrayBuffer())),
      artifact.descriptor.sha256,
    );
  });

  it("同一分享码与请求 ID 的导入授权保持不变，换请求 ID 则不同", async () => {
    const share = await publishPrepared(
      clientFor(owner),
      prepareShare(modules, { accessMode: "public_importable" }),
    );
    const anonymous = clientFor(null);
    const request = (id: string) =>
      anonymous.getContinuation(share.share_code, { schema_version: 1, client_request_id: id });
    const [first, again, other] = [await request("a"), await request("a"), await request("b")];
    assert.equal(first.import_grant_id, again.import_grant_id);
    assert.notEqual(first.import_grant_id, other.import_grant_id);
    assert.ok(first.import_grant_expires_at <= share.expires_at);
  });

  it("私有分享只有所有者设备可预览与导入：匿名要求令牌，其他设备按不存在处理", async () => {
    const share = await publishPrepared(
      clientFor(owner),
      prepareShare(modules, { accessMode: "private" }),
    );
    const continuationInput = { schema_version: 1 as const, client_request_id: "import-private" };

    await clientFor(owner).getPreview(share.share_code);
    await clientFor(owner).getContinuation(share.share_code, continuationInput);

    await expectShareError(clientFor(null).getPreview(share.share_code), {
      kind: "authentication_required",
      code: 3213,
    });
    await expectShareError(clientFor(stranger).getPreview(share.share_code), {
      kind: "not_found",
      code: 3211,
    });
    await expectShareError(
      clientFor(stranger).getContinuation(share.share_code, continuationInput),
      {
        kind: "not_found",
      },
    );
  });

  it("仅预览的公开分享：任何人可预览，只有所有者可导入", async () => {
    const share = await publishPrepared(
      clientFor(owner),
      prepareShare(modules, { accessMode: "public_readonly" }),
    );
    const continuationInput = { schema_version: 1 as const, client_request_id: "import-readonly" };

    await clientFor(null).getPreview(share.share_code);
    await clientFor(stranger).getPreview(share.share_code);
    await expectShareError(
      clientFor(stranger).getContinuation(share.share_code, continuationInput),
      {
        kind: "import_not_allowed",
        code: 3214,
      },
    );
    await expectShareError(clientFor(null).getContinuation(share.share_code, continuationInput), {
      kind: "import_not_allowed",
    });
    await clientFor(owner).getContinuation(share.share_code, continuationInput);
  });

  it("重放同一 client_request_id 的准备得到同一记录，确认后再重放直接返回已确认的分享", async () => {
    const client = clientFor(owner);
    const prepared = prepareShare(modules, {
      accessMode: "public_importable",
      clientRequestId: "req-replay",
    });

    const first = await client.createPreparation(prepared.preparation);
    const replayed = await client.createPreparation(prepared.preparation);
    assert.equal(replayed.preparation_id, first.preparation_id);
    assert.equal(replayed.status, "preparing");

    const share = await client.confirm(first.preparation_id, prepared.confirmRequest);
    const afterConfirm = await client.createPreparation(prepared.preparation);
    assert.equal(afterConfirm.status, "confirmed");
    assert.deepEqual(afterConfirm.share, share);
    assert.deepEqual(await client.confirm(first.preparation_id, prepared.confirmRequest), share);
  });

  it("不同设备使用相同的 client_request_id 互不影响", async () => {
    const prepared = prepareShare(modules, {
      accessMode: "public_importable",
      clientRequestId: "req-shared-id",
    });
    const [first, second] = await Promise.all([
      clientFor(owner).createPreparation(prepared.preparation),
      clientFor(stranger).createPreparation(prepared.preparation),
    ]);
    assert.notEqual(first.preparation_id, second.preparation_id);
    await expectShareError(
      clientFor(stranger).confirm(first.preparation_id, prepared.confirmRequest),
      {
        kind: "not_found",
      },
    );
  });
});
