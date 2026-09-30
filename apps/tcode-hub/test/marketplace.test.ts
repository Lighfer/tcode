import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { CliUsageError } from "../src/cli/command.js";
import { runCliCommand } from "../src/cli/index.js";
import { pluginArchiveFile } from "../src/marketplace/pluginPublisher.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { pluginManifestEntry, writeZip } from "./zipFixtures.js";

interface ManifestEntry {
  name: string;
  version: string;
  category?: string;
  description?: string;
  tags?: string[];
  author?: { name?: string; url?: string };
  source: { source: string; type: string; url: string; sha256: string; path?: string };
}

interface Manifest {
  name: string;
  plugins: ManifestEntry[];
}

const sha256Of = (bytes: ArrayBuffer): string =>
  createHash("sha256").update(new Uint8Array(bytes)).digest("hex");

describe("插件市场发布与下发", () => {
  let testHub: TestHub;
  let output: string[];

  beforeEach(async () => {
    testHub = await createTestHub();
    output = [];
    mock.method(console, "log", (...lines: unknown[]) => {
      output.push(lines.join(" "));
    });
  });

  afterEach(async () => {
    mock.restoreAll();
    await testHub.dispose();
  });

  const publish = async (
    manifest: Record<string, unknown>,
    extraArgs: string[] = [],
    extraEntries: Array<{ name: string; data: string }> = [],
  ): Promise<void> => {
    const zip = await writeZip(join(testHub.root, `${String(manifest.name)}-${Date.now()}.zip`), [
      pluginManifestEntry(manifest),
      ...extraEntries,
    ]);
    await runCliCommand("plugin", ["add", zip, ...extraArgs], testHub.hub);
  };

  const fetchManifest = async (headers?: Record<string, string>): Promise<Manifest> => {
    const response = await testHub.app.request(
      "http://hub.test:51234/marketplace/marketplace.json",
      { headers },
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-cache");
    return (await response.json()) as Manifest;
  };

  it("未发布任何插件时市场清单名称固定且为空", async () => {
    const manifest = await fetchManifest();
    assert.equal(manifest.name, "tcode-hub");
    assert.deepEqual(manifest.plugins, []);
  });

  it("发布后清单包含展示字段与带 sha256 的 zip 来源，包内容可按该哈希下载", async () => {
    await publish(
      {
        name: "demo",
        version: "1.0.0",
        description: "演示插件",
        keywords: ["a", "b"],
        author: { name: "内网团队", url: "http://wiki.local" },
        hooks: { secret: "不应进入公开清单" },
      },
      ["--category", "productivity"],
      [{ name: "skills/hello/SKILL.md", data: "hi" }],
    );
    assert.match(output.at(-1) ?? "", /已发布 demo@1\.0\.0/);

    const { plugins } = await fetchManifest();
    assert.equal(plugins.length, 1);
    const [entry] = plugins as [ManifestEntry];
    assert.equal(entry.name, "demo");
    assert.equal(entry.category, "productivity");
    assert.equal(entry.description, "演示插件");
    assert.deepEqual(entry.tags, ["a", "b"]);
    assert.deepEqual(entry.author, { name: "内网团队", url: "http://wiki.local" });
    assert.equal("hooks" in entry, false);
    assert.equal(entry.source.source, "url");
    assert.equal(entry.source.type, "zip");
    assert.equal(
      entry.source.url,
      `http://hub.test:51234/marketplace/plugins/demo/${entry.source.sha256}.zip`,
    );

    const download = await testHub.app.request(entry.source.url);
    assert.equal(download.status, 200);
    assert.equal(download.headers.get("content-type"), "application/zip");
    assert.match(download.headers.get("cache-control") ?? "", /immutable/);
    const bytes = await download.arrayBuffer();
    assert.equal(sha256Of(bytes), entry.source.sha256);
    assert.equal(Number(download.headers.get("content-length")), bytes.byteLength);

    const head = await testHub.app.request(entry.source.url, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(bytes.byteLength));
  });

  it("下载地址跟随 HUB_PUBLIC_URL 或反向代理声明的协议", async () => {
    await publish({ name: "demo" });
    const proxied = await fetchManifest({ "x-forwarded-proto": "https" });
    assert.match(
      proxied.plugins[0]!.source.url,
      /^https:\/\/hub\.test:51234\/marketplace\/plugins\/demo\//,
    );

    const configured = await createTestHub({ HUB_PUBLIC_URL: "http://tcode.corp:8080" });
    try {
      const zip = await writeZip(join(configured.root, "demo.zip"), [
        pluginManifestEntry({ name: "demo" }),
      ]);
      await runCliCommand("plugin", ["add", zip], configured.hub);
      const response = await configured.app.request(
        "http://127.0.0.1/marketplace/marketplace.json",
      );
      const manifest = (await response.json()) as Manifest;
      assert.match(
        manifest.plugins[0]!.source.url,
        /^http:\/\/tcode\.corp:8080\/marketplace\/plugins\/demo\//,
      );
    } finally {
      await configured.dispose();
    }
  });

  it("显式 --path 会写入清单 source.path", async () => {
    const zip = await writeZip(join(testHub.root, "multi.zip"), [
      pluginManifestEntry({ name: "inner" }, "repo/plugins/inner/"),
    ]);
    await runCliCommand("plugin", ["add", zip, "--path", "repo/plugins/inner"], testHub.hub);
    const { plugins } = await fetchManifest();
    assert.equal(plugins[0]!.source.path, "repo/plugins/inner");
  });

  it("同名再次发布替换为新包并删除旧包文件，旧地址失效", async () => {
    await publish({ name: "demo", version: "1.0.0" });
    const first = testHub.hub.plugins.get("demo")!;
    await publish({ name: "demo", version: "2.0.0" }, [], [{ name: "extra.txt", data: "new" }]);
    const second = testHub.hub.plugins.get("demo")!;

    assert.equal(second.version, "2.0.0");
    assert.notEqual(second.sha256, first.sha256);
    assert.equal(second.createdAt, first.createdAt);
    assert.equal(
      existsSync(pluginArchiveFile(testHub.hub.paths.pluginsDir, "demo", first.sha256)),
      false,
    );
    assert.equal(
      existsSync(pluginArchiveFile(testHub.hub.paths.pluginsDir, "demo", second.sha256)),
      true,
    );
    assert.equal(
      (await testHub.app.request(`/marketplace/plugins/demo/${first.sha256}.zip`)).status,
      404,
    );
    assert.equal(
      (await testHub.app.request(`/marketplace/plugins/demo/${second.sha256}.zip`)).status,
      200,
    );
  });

  it("发布与下架会回收目录内遗留的旧包文件，下架后不留空目录", async () => {
    await publish({ name: "demo" });
    const dir = join(testHub.hub.paths.pluginsDir, "demo");
    const orphan = join(dir, `${"a".repeat(64)}.zip`);
    await writeFile(orphan, "上次删除失败遗留的旧包");

    await publish({ name: "demo", version: "2.0.0" }, [], [{ name: "x.txt", data: "y" }]);
    assert.equal(existsSync(orphan), false);

    await runCliCommand("plugin", ["remove", "demo"], testHub.hub);
    assert.equal(existsSync(dir), false);
  });

  it("相同内容重复发布保持包文件可用", async () => {
    const zip = await writeZip(join(testHub.root, "same.zip"), [
      pluginManifestEntry({ name: "demo" }),
    ]);
    await runCliCommand("plugin", ["add", zip], testHub.hub);
    await runCliCommand("plugin", ["add", zip], testHub.hub);
    const record = testHub.hub.plugins.get("demo")!;
    assert.equal(
      existsSync(pluginArchiveFile(testHub.hub.paths.pluginsDir, "demo", record.sha256)),
      true,
    );
    assert.equal(
      (await testHub.app.request(`/marketplace/plugins/demo/${record.sha256}.zip`)).status,
      200,
    );
  });

  it("下架后清单不再包含该插件，包文件被删除", async () => {
    await publish({ name: "demo" });
    const record = testHub.hub.plugins.get("demo")!;
    await runCliCommand("plugin", ["remove", "demo"], testHub.hub);
    assert.match(output.at(-1) ?? "", /已下架 demo/);
    assert.deepEqual((await fetchManifest()).plugins, []);
    assert.equal(
      existsSync(pluginArchiveFile(testHub.hub.paths.pluginsDir, "demo", record.sha256)),
      false,
    );

    await runCliCommand("plugin", ["remove", "demo"], testHub.hub);
    assert.match(output.at(-1) ?? "", /未发布，无需下架/);
  });

  it("发布失败不会登记插件，也不留下暂存文件", async () => {
    const bad = await writeZip(join(testHub.root, "bad.zip"), [{ name: "readme.txt", data: "x" }]);
    await assert.rejects(runCliCommand("plugin", ["add", bad], testHub.hub), /没有插件清单/);
    assert.deepEqual(testHub.hub.plugins.list(), []);
    const staging = join(testHub.hub.paths.pluginsDir, ".staging");
    assert.deepEqual(existsSync(staging) ? readdirSync(staging) : [], []);
  });

  it("包下载路由拒绝非法名称与哈希，未登记的哈希返回 404", async () => {
    await publish({ name: "demo" });
    const record = testHub.hub.plugins.get("demo")!;
    assert.equal(
      (await testHub.app.request("/marketplace/plugins/Bad_Name/" + record.sha256 + ".zip")).status,
      400,
    );
    assert.equal(
      (await testHub.app.request("/marketplace/plugins/demo/not-a-hash.zip")).status,
      400,
    );
    assert.equal(
      (await testHub.app.request("/marketplace/plugins/demo/" + "0".repeat(64) + ".zip")).status,
      404,
    );
    assert.equal(
      (
        await testHub.app.request(
          "/marketplace/plugins/..%2F..%2Fhub.sqlite/" + record.sha256 + ".zip",
        )
      ).status,
      400,
    );
    assert.equal(
      (await testHub.app.request("/marketplace/plugins/other/" + record.sha256 + ".zip")).status,
      404,
    );
  });

  it("plugin list 输出名称、版本、分类与哈希；未知子命令与缺少参数给出用法错误", async () => {
    await runCliCommand("plugin", ["list"], testHub.hub);
    assert.match(output.at(-1) ?? "", /尚未发布任何插件/);
    await publish({ name: "demo", version: "1.0.0" }, ["--category", "dev"]);
    await runCliCommand("plugin", ["list"], testHub.hub);
    assert.match(output.at(-1) ?? "", /^demo@1\.0\.0 \[dev\]/);

    await assert.rejects(runCliCommand("plugin", ["nope"], testHub.hub), CliUsageError);
    await assert.rejects(runCliCommand("plugin", ["add"], testHub.hub), CliUsageError);
    await assert.rejects(
      runCliCommand("plugin", ["add", "x.zip", "--unknown", "1"], testHub.hub),
      /未知选项/,
    );
    await assert.rejects(
      runCliCommand("plugin", ["add", "x.zip", "--path"], testHub.hub),
      /缺少值/,
    );
  });
});
