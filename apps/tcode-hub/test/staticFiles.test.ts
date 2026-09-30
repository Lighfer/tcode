import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createTestHub, type TestHub } from "./helpers.js";

describe("静态文件服务", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
    const { staticDir } = testHub.hub.paths;
    await mkdir(join(staticDir, "zcode", "electron"), { recursive: true });
    await writeFile(join(staticDir, "latest.yml"), "version: 0.0.6\n");
    await writeFile(join(staticDir, "TCode Setup 0.0.6.exe"), Buffer.alloc(2048, 7));
    await writeFile(join(staticDir, "zcode", "electron", "asset.zip"), "zip");
    await writeFile(join(testHub.hub.config.dataDir, "secret.txt"), "不应被访问");
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("返回更新描述文件并声明 YAML 类型且禁止缓存", async () => {
    const response = await testHub.app.request("/latest.yml");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/yaml; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assert.equal(await response.text(), "version: 0.0.6\n");
  });

  it("支持带空格与编码的安装包文件名，并返回准确的 Content-Length", async () => {
    const response = await testHub.app.request("/TCode%20Setup%200.0.6.exe");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-length"), "2048");
    assert.equal((await response.arrayBuffer()).byteLength, 2048);
  });

  it("HEAD 请求只返回响应头", async () => {
    const response = await testHub.app.request("/latest.yml", { method: "HEAD" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-length"), "15");
    assert.equal(await response.text(), "");
  });

  it("不声明 Range 支持，使差分下载明确退回整包", async () => {
    const response = await testHub.app.request("/latest.yml");
    assert.equal(response.headers.get("accept-ranges"), null);
  });

  it("不存在的文件返回真实 404，而不是回退成页面", async () => {
    const response = await testHub.app.request("/missing.yml");
    assert.equal(response.status, 404);
  });

  it("路径穿越无法读取静态根目录之外的文件", async () => {
    for (const path of [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/..%2fsecret.txt",
      "/zcode/../../secret.txt",
    ]) {
      const response = await testHub.app.request(path);
      assert.notEqual(response.status, 200, path);
    }
  });

  it("非法百分号编码返回 400，且不会抛出未处理错误", async () => {
    const response = await testHub.app.request("/%zz");
    assert.equal(response.status, 400);
  });

  it("目录请求不列目录", async () => {
    const response = await testHub.app.request("/zcode/");
    assert.equal(response.status, 404);
  });

  it("根路径返回运行状态文本，健康检查可用", async () => {
    assert.equal(await (await testHub.app.request("/")).text(), "TCode Hub 运行中");
    const health = await testHub.app.request("/healthz");
    assert.deepEqual(await health.json(), { status: "ok", service: "tcode-hub" });
  });
});

describe("分享落地页托管", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
    const { webDir } = testHub.hub.config;
    await mkdir(join(webDir, "assets"), { recursive: true });
    await writeFile(join(webDir, "index.html"), "<html>landing</html>");
    await writeFile(join(webDir, "assets", "app-abc123.js"), "console.log(1)");
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("中英文分享路径都回退到落地页入口", async () => {
    for (const path of ["/share/abc", "/cn/share/abc"]) {
      const response = await testHub.app.request(path);
      assert.equal(response.status, 200, path);
      assert.equal(await response.text(), "<html>landing</html>");
    }
  });

  it("带哈希的资源长期缓存，入口页不缓存", async () => {
    const asset = await testHub.app.request("/assets/app-abc123.js");
    assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
    const page = await testHub.app.request("/share/abc");
    assert.equal(page.headers.get("cache-control"), "no-cache");
  });

  it("落地页目录不存在时返回 404 提示", async () => {
    const empty = await createTestHub();
    try {
      const response = await empty.app.request("/share/abc");
      assert.equal(response.status, 404);
    } finally {
      await empty.dispose();
    }
  });
});
