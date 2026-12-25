import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { callAdmin, createAdminTestHub } from "./adminFixtures.js";
import type { TestHub } from "./helpers.js";
import { importRepoModule } from "./repoModules.js";
import { pluginArchiveFile } from "../src/marketplace/pluginPublisher.js";
import { buildZip } from "./zipFixtures.js";

type ArchiveKind =
  | "distribution"
  | "distributionNext"
  | "distributionRepair"
  | "distributionProjection";

interface FixedArchive {
  version: string;
  sha256: string;
  bytes: Buffer;
}

interface PluginView {
  name: string;
  version: string;
  sha256: string;
}

/** 固定分发基线：0.6.5 原字节、0.6.6、0.6.7、0.6.8，均为 Git 内经清单校验的真实 ZIP。 */
async function loadFixedArchive(kind: ArchiveKind): Promise<FixedArchive> {
  const assets = await importRepoModule<{
    resolveComputerUseArchive(
      kind: ArchiveKind,
    ): Promise<{ path: string; version: string; sha256: string }>;
  }>("scripts/source-assets.mjs");
  const archive = await assets.resolveComputerUseArchive(kind);
  return {
    version: archive.version,
    sha256: archive.sha256,
    bytes: await readFile(archive.path),
  };
}

/**
 * 给 ZIP 追加末尾注释：条目与运行时清单都不变，只有压缩包字节（SHA-256）改变，
 * 对应管理员把同一份内容重新打包后再次上传的场景。
 */
function withZipComment(zip: Buffer, comment: string): Buffer {
  const text = Buffer.from(comment, "utf8");
  const endOfDirectory = zip.length - 22;
  assert.equal(
    zip.readUInt32LE(endOfDirectory),
    0x06054b50,
    "固定分发包末尾必须是不带注释的目录结束记录",
  );
  const patched = Buffer.concat([zip, text]);
  patched.writeUInt16LE(text.length, endOfDirectory + 20);
  return patched;
}

describe("管理接口发布插件的失败状态码", () => {
  let archives: Record<"0.6.5" | "0.6.6" | "0.6.7" | "0.6.8", FixedArchive>;
  let testHub: TestHub;

  before(async () => {
    const [baseline, next, repair, projection] = await Promise.all([
      loadFixedArchive("distribution"),
      loadFixedArchive("distributionNext"),
      loadFixedArchive("distributionRepair"),
      loadFixedArchive("distributionProjection"),
    ]);
    assert.deepEqual(
      [baseline.version, next.version, repair.version, projection.version],
      ["0.6.5", "0.6.6", "0.6.7", "0.6.8"],
    );
    archives = {
      "0.6.5": baseline,
      "0.6.6": next,
      "0.6.7": repair,
      "0.6.8": projection,
    };
  });

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    mock.restoreAll();
    await testHub.dispose();
  });

  const upload = (bytes: Buffer) =>
    callAdmin<{ plugin: PluginView }>(testHub, "POST", "/plugins", {
      body: bytes,
      headers: { "content-type": "application/zip" },
    });

  const listPlugins = async (): Promise<PluginView[]> =>
    (await callAdmin<{ plugins: PluginView[] }>(testHub, "GET", "/plugins")).body.data.plugins;

  /** 插件目录下实际存在的包文件名，按名称排序。 */
  const storedArchives = async (): Promise<string[]> =>
    (await readdir(testHub.hub.paths.pluginsDir, { recursive: true }))
      .filter((entry) => entry.endsWith(".zip"))
      .map((entry) => basename(entry))
      .sort();

  it("压缩包本身不合格返回 400 并给出原因，不入库", async () => {
    const response = await upload(buildZip([{ name: "a.txt", data: "x" }]));

    assert.equal(response.status, 400);
    assert.equal(response.body.code, 400);
    assert.equal(response.body.success, false);
    assert.equal(
      response.body.msg,
      "压缩包根目录没有插件清单，且不是仅含一个顶层目录的结构，请用 --path 指定插件目录",
    );
    assert.deepEqual(await listPlugins(), []);
    assert.deepEqual(await storedArchives(), []);
  });

  it("登记 0.6.5 之前发布 0.6.7 返回 409 并给出原因，登记后同一份包发布成功", async () => {
    const rejected = await upload(archives["0.6.7"].bytes);

    assert.equal(rejected.status, 409);
    assert.equal(rejected.body.code, 409);
    assert.equal(rejected.body.success, false);
    assert.equal(rejected.body.msg, "发布 Computer Use 0.6.7 前必须先登记完整原字节 0.6.5");
    assert.deepEqual(await listPlugins(), []);
    assert.deepEqual(await storedArchives(), []);

    const baseline = await upload(archives["0.6.5"].bytes);
    assert.equal(baseline.status, 200);
    assert.equal(baseline.body.data.plugin.version, "0.6.5");

    const accepted = await upload(archives["0.6.7"].bytes);
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.plugin.version, "0.6.7");
    assert.deepEqual(
      (await listPlugins()).map((plugin) => [plugin.name, plugin.version, plugin.sha256]),
      [["computer-use", "0.6.7", archives["0.6.7"].sha256]],
    );
  });

  it("登记 0.6.5 之前发布 0.6.8 返回 409，登记后保留四份真实兼容包与原字节", async () => {
    const rejected = await upload(archives["0.6.8"].bytes);

    assert.equal(rejected.status, 409);
    assert.equal(rejected.body.code, 409);
    assert.equal(rejected.body.success, false);
    assert.equal(rejected.body.msg, "发布 Computer Use 0.6.8 前必须先登记完整原字节 0.6.5");
    assert.deepEqual(await listPlugins(), []);
    assert.deepEqual(await storedArchives(), []);

    for (const version of ["0.6.5", "0.6.6", "0.6.7", "0.6.8"] as const) {
      const accepted = await upload(archives[version].bytes);
      assert.equal(accepted.status, 200, version);
      assert.equal(accepted.body.data.plugin.version, version);
    }

    assert.deepEqual(
      (await listPlugins()).map((plugin) => [plugin.name, plugin.version, plugin.sha256]),
      [["computer-use", "0.6.8", archives["0.6.8"].sha256]],
    );
    assert.deepEqual(
      await storedArchives(),
      Object.values(archives)
        .map((archive) => `${archive.sha256}.zip`)
        .sort(),
    );
    for (const version of ["0.6.5", "0.6.6", "0.6.7", "0.6.8"] as const) {
      const archive = archives[version];
      assert.deepEqual(
        await readFile(
          pluginArchiveFile(testHub.hub.paths.pluginsDir, "computer-use", archive.sha256),
        ),
        archive.bytes,
        version,
      );
      const download = await testHub.app.request(
        `/marketplace/plugins/computer-use/${archive.sha256}.zip`,
      );
      assert.equal(download.status, 200, version);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), archive.bytes, version);
    }
    const compatibilityRows = testHub.hub.db
      .prepare("SELECT version, compatibility_json FROM computer_use_versions ORDER BY version")
      .all() as Array<{ version: string; compatibility_json: string }>;
    assert.deepEqual(
      compatibilityRows.map((row) => row.version),
      ["0.6.5", "0.6.6", "0.6.7", "0.6.8"],
    );
    const expectedMinimum: Record<string, string> = {
      "0.6.5": "0.0.11",
      "0.6.6": "0.0.18",
      "0.6.7": "0.0.18",
      "0.6.8": "0.0.23",
    };
    for (const row of compatibilityRows) {
      const compatibility = JSON.parse(row.compatibility_json) as {
        minimumClientVersion: string;
        electronVersion: string;
        runtimeFingerprint: string;
      };
      assert.equal(compatibility.minimumClientVersion, expectedMinimum[row.version]);
      assert.equal(compatibility.electronVersion, row.version === "0.6.5" ? "41.0.3" : "44.7.0");
      assert.match(compatibility.runtimeFingerprint, /^[a-f0-9]{64}$/u);
    }
  });

  it("非原字节的 0.6.5 与同版本不同字节都返回 409，已登记的版本与包文件不变", async () => {
    const rebuiltBaseline = await upload(withZipComment(archives["0.6.5"].bytes, "重新打包"));
    assert.equal(rebuiltBaseline.status, 409);
    assert.equal(
      rebuiltBaseline.body.msg,
      "Computer Use 0.6.5 必须使用原字节分发基线，不能重建覆盖",
    );
    assert.deepEqual(await listPlugins(), []);
    assert.deepEqual(await storedArchives(), []);

    assert.equal((await upload(archives["0.6.5"].bytes)).status, 200);
    assert.equal((await upload(archives["0.6.6"].bytes)).status, 200);

    const rebuiltNext = await upload(withZipComment(archives["0.6.6"].bytes, "重新打包"));
    assert.equal(rebuiltNext.status, 409);
    assert.equal(rebuiltNext.body.code, 409);
    assert.equal(rebuiltNext.body.success, false);
    assert.equal(rebuiltNext.body.msg, "Computer Use 同版本不同字节不能替换已登记分发包");

    assert.deepEqual(
      (await listPlugins()).map((plugin) => [plugin.name, plugin.version, plugin.sha256]),
      [["computer-use", "0.6.6", archives["0.6.6"].sha256]],
    );
    assert.deepEqual(
      await storedArchives(),
      [`${archives["0.6.5"].sha256}.zip`, `${archives["0.6.6"].sha256}.zip`].sort(),
    );
    assert.deepEqual(
      await readFile(
        pluginArchiveFile(testHub.hub.paths.pluginsDir, "computer-use", archives["0.6.6"].sha256),
      ),
      archives["0.6.6"].bytes,
    );

    assert.equal((await upload(archives["0.6.7"].bytes)).status, 200);
    assert.equal((await upload(archives["0.6.8"].bytes)).status, 200);
    const rebuiltProjection = await upload(withZipComment(archives["0.6.8"].bytes, "重新打包"));
    assert.equal(rebuiltProjection.status, 409);
    assert.equal(rebuiltProjection.body.code, 409);
    assert.equal(rebuiltProjection.body.success, false);
    assert.equal(rebuiltProjection.body.msg, "Computer Use 同版本不同字节不能替换已登记分发包");
    assert.deepEqual(
      (await listPlugins()).map((plugin) => [plugin.name, plugin.version, plugin.sha256]),
      [["computer-use", "0.6.8", archives["0.6.8"].sha256]],
    );
    assert.deepEqual(
      await storedArchives(),
      Object.values(archives)
        .map((archive) => `${archive.sha256}.zip`)
        .sort(),
    );
    assert.deepEqual(
      await readFile(
        pluginArchiveFile(testHub.hub.paths.pluginsDir, "computer-use", archives["0.6.8"].sha256),
      ),
      archives["0.6.8"].bytes,
    );
  });

  it("市场清单按能力头切换 0.0.22 与 0.0.23 选包，并保留 Vary", async () => {
    for (const version of ["0.6.5", "0.6.6", "0.6.7", "0.6.8"] as const) {
      assert.equal((await upload(archives[version].bytes)).status, 200);
    }

    const selected = async (header?: string) => {
      const response = await testHub.app.request("http://hub.test/marketplace/marketplace.json", {
        headers: header === undefined ? {} : { "X-TCode-Plugin-Runtime": header },
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-cache");
      assert.equal(response.headers.get("vary"), "X-TCode-Plugin-Runtime");
      const manifest = (await response.json()) as {
        plugins: Array<{ name: string; version: string; source: { sha256: string } }>;
      };
      return manifest.plugins.find((plugin) => plugin.name === "computer-use");
    };
    const capability = (appVersion: string, overrides: Record<string, unknown> = {}) =>
      JSON.stringify({
        appVersion,
        electronVersion: "44.7.0",
        platform: "win32",
        arch: "x64",
        ...overrides,
      });

    const oldModern = await selected(capability("0.0.22"));
    assert.equal(oldModern?.version, "0.6.7");
    assert.equal(oldModern?.source.sha256, archives["0.6.7"].sha256);

    const newModern = await selected(capability("0.0.23"));
    assert.equal(newModern?.version, "0.6.8");
    assert.equal(newModern?.source.sha256, archives["0.6.8"].sha256);

    const legacy = await selected();
    assert.equal(legacy?.version, "0.6.5");
    assert.equal(legacy?.source.sha256, archives["0.6.5"].sha256);

    assert.equal(await selected(capability("0.0.22", { platform: "darwin" })), undefined);
    // 用 HTTP 可承载的截断 JSON，确保请求真的到达 Hub 的能力解析分支。
    const malformed = await selected('{"appVersion":"0.0.23"');
    assert.equal(malformed?.version, "0.6.5");
    assert.equal(malformed?.source.sha256, archives["0.6.5"].sha256);
  });

  it("已登记的 0.6.5 包文件损坏属于 Hub 数据故障，返回通用 500 并把原因写入日志", async () => {
    assert.equal((await upload(archives["0.6.5"].bytes)).status, 200);
    await writeFile(
      pluginArchiveFile(testHub.hub.paths.pluginsDir, "computer-use", archives["0.6.5"].sha256),
      "隔离测试：旧兼容包被破坏",
    );
    const errorLog = mock.method(console, "error", () => {});

    const response = await upload(archives["0.6.6"].bytes);

    assert.equal(response.status, 500);
    assert.equal(response.body.code, 500);
    assert.equal(response.body.success, false);
    assert.equal(response.body.msg, "服务内部错误");
    const logged = errorLog.mock.calls.map((call) => String(call.arguments[0])).join("\n");
    assert.match(logged, /处理 POST \/admin\/api\/plugins 时出现未预期错误/u);
    assert.match(logged, /Computer Use 旧兼容包已损坏，停止新版本发布并保留登记/u);
    assert.deepEqual(
      (await listPlugins()).map((plugin) => [plugin.name, plugin.version, plugin.sha256]),
      [["computer-use", "0.6.5", archives["0.6.5"].sha256]],
    );
  });
});
