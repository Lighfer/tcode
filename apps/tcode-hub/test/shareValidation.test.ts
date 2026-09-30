import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import { createTestHub, listenOnAddress, type TestHub } from "./helpers.js";
import {
  artifactForm,
  deviceToken,
  loadShareModules,
  markdownArtifact,
  prepareShare,
  rawShareRequest,
  sha256Hex,
  type ConfirmRequest,
  type Descriptor,
  type PreparedShare,
  type ShareModules,
} from "./shareFixtures.js";

const owner = deviceToken("owner");
const stranger = deviceToken("stranger");

describe("分享发布：请求校验与错误码", () => {
  let modules: ShareModules;
  let testHub: TestHub | undefined;
  let origin: string;
  let closeServer: (() => Promise<void>) | undefined;

  before(async () => {
    modules = await loadShareModules();
  });

  afterEach(async () => {
    await closeServer?.();
    closeServer = undefined;
    await testHub?.dispose();
    testHub = undefined;
  });

  const start = async (env: NodeJS.ProcessEnv = {}): Promise<void> => {
    testHub = await createTestHub(env);
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
  };

  const prepare = async (prepared: PreparedShare, token = owner): Promise<string> => {
    const result = await rawShareRequest(origin, "/shares/preparations", {
      token,
      json: prepared.preparation,
    });
    assert.equal(result.status, 200);
    return (result.body.data as { preparation_id: string }).preparation_id;
  };

  const upload = (preparationId: string, descriptor: unknown, bytes: Uint8Array, token = owner) =>
    rawShareRequest(origin, `/shares/preparations/${preparationId}/artifacts`, {
      token,
      form: artifactForm(descriptor, bytes),
    });

  const confirm = (preparationId: string, json: unknown, token = owner) =>
    rawShareRequest(origin, `/shares/preparations/${preparationId}/confirm`, { token, json });

  const expectFailure = (
    result: Awaited<ReturnType<typeof rawShareRequest>>,
    status: number,
    code: number,
    message?: RegExp,
  ): void => {
    assert.equal(result.status, status);
    assert.equal(result.body.success, false);
    assert.equal(result.body.code, code);
    if (message) assert.match(result.body.msg, message);
  };

  it("发布侧接口缺少令牌或令牌格式非法时返回 3201", async () => {
    await start();
    const invalidTokens: Array<string | null> = [
      null,
      "too-short",
      "x".repeat(31),
      "x".repeat(513),
      `${"a".repeat(20)}!${"b".repeat(20)}`,
    ];
    for (const token of invalidTokens) {
      expectFailure(await rawShareRequest(origin, "/shares/capabilities", { token }), 401, 3201);
      expectFailure(
        await rawShareRequest(origin, "/shares/preparations", { token, json: {} }),
        401,
        3201,
      );
    }
  });

  it("准备请求：版本过高、访问模式非法、附件数量超限、请求体非法或过大都被拒绝", async () => {
    await start({ HUB_SHARE_MAX_ARTIFACTS: "2" });
    const { preparation } = prepareShare(modules, { accessMode: "public_importable" });
    const post = (json: unknown) =>
      rawShareRequest(origin, "/shares/preparations", { token: owner, json });

    expectFailure(await post({ ...preparation, schema_version: 2 }), 400, 3203, /schema_version/);
    expectFailure(await post({ ...preparation, access_mode: "everyone" }), 400, 3203);
    expectFailure(await post({ ...preparation, payload_sha256: "abc" }), 400, 3203);
    expectFailure(await post({ ...preparation, artifact_count: 3 }), 413, 3209, /附件数量/);
    expectFailure(
      await rawShareRequest(origin, "/shares/preparations", { token: owner, rawBody: "{oops" }),
      400,
      3203,
      /JSON/,
    );
    expectFailure(
      await rawShareRequest(origin, "/shares/preparations", {
        token: owner,
        rawBody: JSON.stringify({ padding: "x".repeat(70 * 1024) }),
      }),
      413,
      3209,
    );
  });

  it("同一 client_request_id 携带不同内容重放时返回 3204", async () => {
    await start();
    const prepared = prepareShare(modules, {
      accessMode: "private",
      clientRequestId: "req-mismatch",
    });
    await prepare(prepared);
    const changes: Array<Partial<PreparedShare["preparation"]>> = [
      { title: "另一个标题" },
      { access_mode: "public_importable" },
      { payload_sha256: sha256Hex("other") },
      { artifact_count: 1 },
    ];
    for (const change of changes) {
      const result = await rawShareRequest(origin, "/shares/preparations", {
        token: owner,
        json: { ...prepared.preparation, ...change },
      });
      expectFailure(result, 400, 3204);
    }
  });

  it("上传：摘要或大小与描述不一致返回 3210，不支持的类型返回 3208，描述非法返回 3203", async () => {
    await start();
    const artifact = markdownArtifact("doc", "# 文档");
    const id = await prepare(
      prepareShare(modules, { accessMode: "private", artifacts: [artifact] }),
    );

    expectFailure(
      await upload(id, { ...artifact.descriptor, sha256: sha256Hex("篡改") }, artifact.bytes),
      400,
      3210,
      /摘要/,
    );
    expectFailure(
      await upload(
        id,
        { ...artifact.descriptor, size_bytes: artifact.bytes.length + 1 },
        artifact.bytes,
      ),
      400,
      3210,
      /大小/,
    );
    const svg: Descriptor = {
      ...artifact.descriptor,
      artifact_type: "image",
      extension: "svg",
      mime_type: "image/svg+xml",
    };
    expectFailure(await upload(id, svg, artifact.bytes), 400, 3208);
    expectFailure(
      await upload(id, { ...artifact.descriptor, mime_type: "text/html" }, artifact.bytes),
      400,
      3208,
    );
    expectFailure(
      await upload(id, { ...artifact.descriptor, artifact_type: "exe" }, artifact.bytes),
      400,
      3203,
    );
    expectFailure(await upload(id, "不是对象", artifact.bytes), 400, 3203);

    const withoutFile = new FormData();
    withoutFile.set("descriptor", JSON.stringify(artifact.descriptor));
    expectFailure(
      await rawShareRequest(origin, `/shares/preparations/${id}/artifacts`, {
        token: owner,
        form: withoutFile,
      }),
      400,
      3210,
    );
  });

  it("上传：单个附件、附件总量、附件数量超限被拒绝，重复上传同一附件按覆盖处理", async () => {
    await start({ HUB_SHARE_MAX_ARTIFACT_MB: "0.001", HUB_SHARE_MAX_TOTAL_ARTIFACT_MB: "0.002" });
    const sized = (name: string, size: number) => markdownArtifact(name, name.padEnd(size, "x"));
    const [first, second, third] = [sized("a", 1000), sized("b", 1000), sized("c", 1000)];
    const id = await prepare(
      prepareShare(modules, { accessMode: "private", artifacts: [first, second, third] }),
    );

    expectFailure(
      await upload(id, sized("big", 1500).descriptor, sized("big", 1500).bytes),
      413,
      3209,
      /单个附件/,
    );
    assert.equal((await upload(id, first.descriptor, first.bytes)).status, 200);
    assert.equal((await upload(id, first.descriptor, first.bytes)).status, 200);
    assert.equal((await upload(id, second.descriptor, second.bytes)).status, 200);
    expectFailure(await upload(id, third.descriptor, third.bytes), 413, 3209, /总大小/);

    const single = markdownArtifact("only", "one");
    const singleId = await prepare(
      prepareShare(modules, { accessMode: "private", artifacts: [single] }),
    );
    assert.equal((await upload(singleId, single.descriptor, single.bytes)).status, 200);
    const extra = markdownArtifact("extra", "two");
    expectFailure(await upload(singleId, extra.descriptor, extra.bytes), 400, 3203, /数量/);
  });

  it("准备只对创建它的设备可见，确认之后不能再上传附件", async () => {
    await start();
    const artifact = markdownArtifact("doc", "内容");
    const prepared = prepareShare(modules, { accessMode: "private", artifacts: [artifact] });
    const id = await prepare(prepared);

    expectFailure(await upload(id, artifact.descriptor, artifact.bytes, stranger), 404, 3211);
    expectFailure(await confirm(id, prepared.confirmRequest, stranger), 404, 3211);
    expectFailure(
      await upload("00000000-0000-0000-0000-000000000000", artifact.descriptor, artifact.bytes),
      404,
      3211,
    );

    assert.equal((await upload(id, artifact.descriptor, artifact.bytes)).status, 200);
    assert.equal((await confirm(id, prepared.confirmRequest)).status, 200);
    expectFailure(await upload(id, artifact.descriptor, artifact.bytes), 400, 3203, /已确认/);
  });

  it("确认：缺少披露确认返回 3206，附件未传全返回 3210，失败后可用正确请求重试", async () => {
    await start();
    const artifact = markdownArtifact("doc", "内容");
    const prepared = prepareShare(modules, { accessMode: "private", artifacts: [artifact] });
    const id = await prepare(prepared);

    expectFailure(await confirm(id, prepared.confirmRequest), 400, 3210, /已上传 0 个/);
    await upload(id, artifact.descriptor, artifact.bytes);

    const { disclosure_confirmation: _omitted, ...withoutDisclosure } = prepared.confirmRequest;
    expectFailure(await confirm(id, withoutDisclosure), 400, 3206);
    expectFailure(
      await confirm(id, {
        ...prepared.confirmRequest,
        disclosure_confirmation: {
          ...prepared.confirmRequest.disclosure_confirmation,
          acknowledged_no_secret_detection: false,
        },
      }),
      400,
      3206,
    );

    assert.equal((await confirm(id, prepared.confirmRequest)).status, 200);
  });

  it("确认：请求体、投影与附件集合任一摘要不一致都返回 3204", async () => {
    await start();
    const artifact = markdownArtifact("doc", "内容");
    const base = prepareShare(modules, { accessMode: "private", artifacts: [artifact] });

    const verifyTampered = async (
      label: string,
      tampered: ConfirmRequest,
      message: RegExp,
    ): Promise<void> => {
      const prepared: PreparedShare = {
        ...base,
        confirmRequest: tampered,
        preparation: {
          ...base.preparation,
          client_request_id: `req-${label}`,
          payload_sha256: modules.integrity.sha256ConversationShareJson(tampered),
        },
      };
      const id = await prepare(prepared);
      await upload(id, artifact.descriptor, artifact.bytes);
      expectFailure(await confirm(id, tampered), 400, 3204, message);
    };

    await verifyTampered(
      "projection",
      {
        ...base.confirmRequest,
        integrity: { ...base.confirmRequest.integrity, projection_sha256: "0".repeat(64) },
      },
      /projection_sha256/,
    );
    await verifyTampered(
      "artifact-set",
      {
        ...base.confirmRequest,
        integrity: { ...base.confirmRequest.integrity, artifact_set_sha256: "0".repeat(64) },
      },
      /artifact_set_sha256/,
    );

    const id = await prepare({
      ...base,
      preparation: { ...base.preparation, client_request_id: "req-payload" },
    });
    await upload(id, artifact.descriptor, artifact.bytes);
    expectFailure(
      await confirm(id, { ...base.confirmRequest, selected_product_turn_ids: ["pt-1", "pt-2"] }),
      400,
      3204,
      /payload_sha256/,
    );
  });

  it("确认：投影行数超过上限返回 3209", async () => {
    await start({ HUB_SHARE_MAX_ROWS: "1" });
    const prepared = prepareShare(modules, { accessMode: "private" });
    const id = await prepare(prepared);
    expectFailure(await confirm(id, prepared.confirmRequest), 413, 3209, /rows/);
  });
});
