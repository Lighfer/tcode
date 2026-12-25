import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { CliUsageError } from "../src/cli/command.js";
import { runCliCommand } from "../src/cli/index.js";
import { createHubContext } from "../src/context.js";
import { createHubApp } from "../src/http/app.js";
import { discardShare, purgeExpiredShares } from "../src/share/shareLifecycle.js";
import { ShareFiles } from "../src/share/shareFiles.js";
import { createTestHub, listenOnAddress, type TestHub } from "./helpers.js";
import {
  createShareClient,
  deviceToken,
  expectShareError,
  loadShareModules,
  markdownArtifact,
  prepareShare,
  publishPrepared,
  rawShareRequest,
  sha256Hex,
  type AccessMode,
  type SampleArtifact,
  type ShareModules,
  type ShareRecord,
} from "./shareFixtures.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const owner = deviceToken("owner");
const stranger = deviceToken("stranger");

describe("分享生命周期：下载签名、过期清理、撤销与运维命令", () => {
  let modules: ShareModules;
  let testHub: TestHub;
  let origin: string;
  let closeServer: () => Promise<void>;
  let output: string[];

  before(async () => {
    modules = await loadShareModules();
  });

  beforeEach(async () => {
    testHub = await createTestHub();
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
    output = [];
    mock.method(console, "log", (...lines: unknown[]) => {
      output.push(lines.join(" "));
    });
  });

  afterEach(async () => {
    mock.timers.reset();
    mock.restoreAll();
    await closeServer();
    await testHub.dispose();
  });

  const clientFor = (token: string | null) => createShareClient(modules, origin, token);

  const publish = (
    options: {
      accessMode?: AccessMode;
      artifacts?: SampleArtifact[];
      clientRequestId?: string;
    } = {},
  ): Promise<ShareRecord> =>
    publishPrepared(
      clientFor(owner),
      prepareShare(modules, {
        accessMode: options.accessMode ?? "public_importable",
        artifacts: options.artifacts ?? [markdownArtifact("doc", "# 文档")],
        clientRequestId: options.clientRequestId,
      }),
    );

  const downloadUrlOf = async (share: ShareRecord): Promise<string> => {
    const preview = await clientFor(null).getPreview(share.share_code);
    return preview.artifacts[0]!.url;
  };

  const shareIdOf = (share: ShareRecord): string =>
    testHub.hub.shares.findByCode(share.share_code)!.id;

  const expectRejectedLink = async (url: string | URL): Promise<void> => {
    const response = await fetch(url);
    assert.equal(response.status, 403);
    assert.equal(((await response.json()) as { code: number }).code, 3203);
  };

  it("下载地址：签名、过期时间、分享码、附件 ID 任一被改动都会被拒绝", async () => {
    const share = await publish();
    const other = await publish({ artifacts: [markdownArtifact("other", "另一份")] });
    const url = new URL(await downloadUrlOf(share));
    const withParam = (key: string, value: string | null): URL => {
      const next = new URL(url);
      if (value === null) next.searchParams.delete(key);
      else next.searchParams.set(key, value);
      return next;
    };

    // 32 字节签名的 base64url 末位字符只有 4 位有效，改末位约 1/16 的概率解码出相同字节；
    // 改首位字符一定会改变解码结果。
    const signature = url.searchParams.get("sig")!;
    await expectRejectedLink(
      withParam("sig", `${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`),
    );
    await expectRejectedLink(withParam("sig", null));
    await expectRejectedLink(withParam("exp", String(Number(url.searchParams.get("exp")) + 1000)));
    await expectRejectedLink(withParam("exp", null));
    await expectRejectedLink(withParam("exp", "not-a-number"));
    await expectRejectedLink(url.href.replace(share.share_code, other.share_code));
    await expectRejectedLink(url.href.replace("art-doc", "art-other"));
    assert.equal((await fetch(url)).status, 200);
  });

  it("下载地址：不需要令牌，HEAD 只返回响应头，登记的文件缺失时返回 404", async () => {
    const share = await publish();
    const url = await downloadUrlOf(share);

    const head = await fetch(url, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(Buffer.byteLength("# 文档")));
    assert.match(
      head.headers.get("content-disposition") ?? "",
      /^inline; filename\*=UTF-8''doc\.md$/,
    );
    assert.equal(await head.text(), "");

    await rm(join(testHub.hub.paths.sharesDir, shareIdOf(share), ShareFiles.fileName("art-doc")));
    const missing = await fetch(url);
    assert.equal(missing.status, 404);
    assert.equal(((await missing.json()) as { code: number }).code, 3211);
  });

  it("时间推进：预览下载地址 1 小时后失效，分享过期后返回 3212，清理后返回 3211", async () => {
    const share = await publish();
    const staleUrl = await downloadUrlOf(share);
    const shareId = shareIdOf(share);

    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    mock.timers.tick(HOUR_MS + 60_000);
    await expectRejectedLink(staleUrl);
    assert.equal((await fetch(await downloadUrlOf(share))).status, 200);

    mock.timers.tick(testHub.hub.config.share.ttlMs);
    await expectShareError(clientFor(null).getPreview(share.share_code), {
      kind: "expired",
      code: 3212,
      status: 410,
    });
    await expectShareError(
      clientFor(null).getContinuation(share.share_code, {
        schema_version: 1,
        client_request_id: "late",
      }),
      { kind: "expired" },
    );

    assert.equal(await purgeExpiredShares(testHub.hub.shares, testHub.hub.shareFiles), 1);
    assert.equal(existsSync(join(testHub.hub.paths.sharesDir, shareId)), false);
    await expectShareError(clientFor(null).getPreview(share.share_code), {
      kind: "not_found",
      code: 3211,
    });
  });

  it("私有分享过期后仍按访问矩阵应答：非所有者看不到过期信息", async () => {
    const share = await publish({ accessMode: "private" });
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    mock.timers.tick(testHub.hub.config.share.ttlMs + DAY_MS);

    await expectShareError(clientFor(owner).getPreview(share.share_code), { kind: "expired" });
    await expectShareError(clientFor(stranger).getPreview(share.share_code), { kind: "not_found" });
    await expectShareError(clientFor(null).getPreview(share.share_code), {
      kind: "authentication_required",
    });
  });

  it("超时未确认的准备被清理，同一请求 ID 可重新发起", async () => {
    const artifact = markdownArtifact("draft", "草稿");
    const prepared = prepareShare(modules, {
      accessMode: "private",
      artifacts: [artifact],
      clientRequestId: "req-abandoned",
    });
    const client = clientFor(owner);
    const first = await client.createPreparation(prepared.preparation);
    await client.uploadArtifact(
      first.preparation_id,
      artifact.descriptor,
      new Blob([new Uint8Array(artifact.bytes)]),
    );
    const directory = join(testHub.hub.paths.sharesDir, first.preparation_id);
    assert.equal(existsSync(directory), true);

    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    mock.timers.tick(25 * HOUR_MS);
    await expectShareError(client.confirm(first.preparation_id, prepared.confirmRequest), {
      kind: "expired",
    });

    assert.equal(await purgeExpiredShares(testHub.hub.shares, testHub.hub.shareFiles), 1);
    assert.equal(existsSync(directory), false);
    const second = await client.createPreparation(prepared.preparation);
    assert.notEqual(second.preparation_id, first.preparation_id);
  });

  it("撤销分享会删除记录与附件文件，此前签发的下载地址随之失效", async () => {
    const share = await publish();
    const url = await downloadUrlOf(share);
    const shareId = shareIdOf(share);

    await discardShare(testHub.hub.shares, testHub.hub.shareFiles, shareId);

    assert.equal(existsSync(join(testHub.hub.paths.sharesDir, shareId)), false);
    assert.equal((await fetch(url)).status, 404);
    await expectShareError(clientFor(owner).getPreview(share.share_code), { kind: "not_found" });
  });

  it("重启后签名密钥保持不变，重启前签发的下载地址仍可使用", async () => {
    const share = await publish();
    const url = new URL(await downloadUrlOf(share));
    await closeServer();
    testHub.hub.db.close();

    const restarted = createHubContext(testHub.hub.config);
    const listening = await listenOnAddress(createHubApp(restarted));
    try {
      const response = await fetch(`${listening.origin}${url.pathname}${url.search}`);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), "# 文档");
    } finally {
      await listening.close();
      restarted.db.close();
    }
    closeServer = async () => undefined;
  });

  it("接口成功信封与错误信封结构稳定，未知分享码返回 3211", async () => {
    const result = await rawShareRequest(origin, "/shares/no-such-code/preview");
    assert.equal(result.status, 404);
    const requestId = result.headers.get("x-request-id");
    assert.match(
      requestId ?? "",
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu,
    );
    assert.deepEqual(result.body, {
      code: 3211,
      success: false,
      msg: result.body.msg,
      logid: requestId,
    });
  });

  it("管理命令 share list / revoke / gc", async () => {
    const share = await publish();
    await runCliCommand("share", ["list"], testHub.hub);
    const line = output.at(-1) ?? "";
    assert.ok(line.startsWith(share.share_code));
    assert.match(line, /public_importable/);
    assert.match(line, /附件 1/);
    assert.ok(line.includes(sha256Hex(owner).slice(0, 8)));
    assert.ok(line.endsWith("Hub 分享测试"));

    await runCliCommand("doctor", [], testHub.hub);
    assert.match(output.join("\n"), /有效分享数量: 1/);

    testHub.hub.db.prepare("UPDATE shares SET expires_at = 1 WHERE code = ?").run(share.share_code);
    await runCliCommand("share", ["gc"], testHub.hub);
    assert.equal(output.at(-1), "已清理 1 个过期分享");
    await runCliCommand("share", ["list"], testHub.hub);
    assert.equal(output.at(-1), "当前没有有效分享");

    const second = await publish({ clientRequestId: "req-second" });
    const secondDirectory = join(testHub.hub.paths.sharesDir, shareIdOf(second));
    await runCliCommand("share", ["revoke", second.share_code], testHub.hub);
    assert.equal(output.at(-1), `已撤销分享 ${second.share_code}`);
    assert.equal(existsSync(secondDirectory), false);
    await runCliCommand("share", ["revoke", second.share_code], testHub.hub);
    assert.match(output.at(-1) ?? "", /不存在，无需撤销/);
  });

  it("share 命令缺少或使用未知子命令时给出用法错误", async () => {
    await assert.rejects(runCliCommand("share", [], testHub.hub), CliUsageError);
    await assert.rejects(runCliCommand("share", ["nope"], testHub.hub), CliUsageError);
    await assert.rejects(runCliCommand("share", ["revoke"], testHub.hub), CliUsageError);
  });
});
