import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { inspectPluginArchive } from "../src/marketplace/pluginArchive.js";
import { pluginManifestEntry, writeZip, type ZipFixtureEntry } from "./zipFixtures.js";

describe("插件压缩包校验", () => {
  let dir: string;
  let counter = 0;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "tcode-hub-archive-"));
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const zipOf = (entries: readonly ZipFixtureEntry[]): Promise<string> =>
    writeZip(join(dir, `case-${counter++}.zip`), entries);

  it("压缩包根目录含清单时直接读取名称与版本", async () => {
    const zip = await zipOf([pluginManifestEntry({ name: "demo", version: "1.2.3" })]);
    const info = await inspectPluginArchive(zip);
    assert.equal(info.name, "demo");
    assert.equal(info.version, "1.2.3");
    assert.equal(info.archivePath, undefined);
  });

  it("GitHub 仓库压缩包只有一个顶层目录时取该目录，版本缺省为 0.0.0", async () => {
    const zip = await zipOf([
      { name: "repo-main/README.md", data: "x" },
      pluginManifestEntry({ name: "from-github" }, "repo-main/", ".tcode-plugin"),
    ]);
    const info = await inspectPluginArchive(zip);
    assert.equal(info.name, "from-github");
    assert.equal(info.version, "0.0.0");
    assert.equal(info.archivePath, undefined);
  });

  it("包含多个插件的压缩包必须用 path 指定目录，并把目录带入结果", async () => {
    const zip = await zipOf([
      { name: "repo/README.md", data: "x" },
      pluginManifestEntry({ name: "first" }, "repo/plugins/first/"),
      pluginManifestEntry({ name: "second" }, "repo/plugins/second/", ".codex-plugin"),
    ]);
    await assert.rejects(inspectPluginArchive(zip), /没有插件清单/);
    const info = await inspectPluginArchive(zip, { path: "repo/plugins/second/" });
    assert.equal(info.name, "second");
    assert.equal(info.archivePath, "repo/plugins/second");
    await assert.rejects(inspectPluginArchive(zip, { path: "repo/plugins/missing" }), /不存在目录/);
  });

  it("多个顶层条目且根目录无清单时拒绝（与客户端定位规则一致）", async () => {
    const zip = await zipOf([
      { name: "__MACOSX/._x", data: "x" },
      pluginManifestEntry({ name: "demo" }, "demo/"),
    ]);
    await assert.rejects(inspectPluginArchive(zip), /没有插件清单/);
  });

  it("清单缺失、不是 JSON 或名称非法都被拒绝", async () => {
    await assert.rejects(
      inspectPluginArchive(await zipOf([{ name: "a.txt", data: "x" }])),
      /没有插件清单/,
    );
    await assert.rejects(
      inspectPluginArchive(
        await zipOf([{ name: ".claude-plugin/plugin.json", data: "{not json" }]),
      ),
      /合法的 JSON/,
    );
    await assert.rejects(
      inspectPluginArchive(await zipOf([{ name: ".claude-plugin/plugin.json", data: "[]" }])),
      /必须是 JSON 对象/,
    );
    await assert.rejects(
      inspectPluginArchive(await zipOf([pluginManifestEntry({ name: "Bad Name" })])),
      /name 必须匹配/,
    );
    await assert.rejects(
      inspectPluginArchive(await zipOf([pluginManifestEntry({ version: "1" })])),
      /name 必须匹配/,
    );
  });

  it("拒绝越界路径、绝对路径、盘符、符号链接与加密条目", async () => {
    const manifest = pluginManifestEntry({ name: "demo" });
    for (const [label, entry] of [
      ["越界", { name: "../evil.txt", data: "x" }],
      ["绝对路径", { name: "/etc/passwd", data: "x" }],
      ["盘符", { name: "C:/evil.txt", data: "x" }],
      ["符号链接", { name: "link", data: "target", unixMode: 0o120777 }],
      ["加密", { name: "secret.bin", data: "x", flags: 0x1 }],
    ] as const) {
      await assert.rejects(
        inspectPluginArchive(await zipOf([manifest, entry])),
        Error,
        `${label}条目应被拒绝`,
      );
    }
  });

  it("显式 path 同样经过路径安全校验，含反斜杠的 path 被拒绝", async () => {
    const zip = await zipOf([pluginManifestEntry({ name: "demo" })]);
    await assert.rejects(inspectPluginArchive(zip, { path: "../outside" }), /不安全的路径/);
    await assert.rejects(inspectPluginArchive(zip, { path: "a\\b" }), /不安全的路径/);
  });

  it("不是 zip 的文件在打开阶段失败", async () => {
    const file = join(dir, "not-a-zip.zip");
    await writeFile(file, "这不是压缩包");
    await assert.rejects(inspectPluginArchive(file), /End of central directory/i);
  });

  it("空压缩包没有可用的插件根目录", async () => {
    await assert.rejects(inspectPluginArchive(await zipOf([])), /没有插件清单/);
  });
});
