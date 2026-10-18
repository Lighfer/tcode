import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { callAdmin, createAdminTestHub, HUB_ORIGIN } from "./adminFixtures.js";
import type { TestHub } from "./helpers.js";

const INDEX_HTML = '<!doctype html><html><body><div id="root"></div></body></html>';

describe("管理页静态资源", () => {
  let testHub: TestHub;
  let adminDir: string;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
    adminDir = testHub.hub.config.admin.webDir;
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const deploy = async (): Promise<void> => {
    await mkdir(join(adminDir, "assets"), { recursive: true });
    await writeFile(join(adminDir, "index.html"), INDEX_HTML);
    await writeFile(join(adminDir, "assets", "app-abc123.js"), "console.log('admin')");
    await writeFile(join(adminDir, "secret.txt"), "not-under-assets");
    await writeFile(join(testHub.root, "outside.txt"), "outside");
  };

  const get = async (path: string, method = "GET"): Promise<Response> =>
    await testHub.app.request(`${HUB_ORIGIN}${path}`, { method });

  it("入口页无需凭据即可加载，并带安全响应头且不缓存", async () => {
    await deploy();
    for (const path of ["/admin", "/admin/", "/admin/plugins", "/admin/static/files"]) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.equal(await response.text(), INDEX_HTML);
      assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
      assert.equal(response.headers.get("cache-control"), "no-cache");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.equal(response.headers.get("referrer-policy"), "no-referrer");
      const policy = response.headers.get("content-security-policy") ?? "";
      assert.match(policy, /default-src 'self'/);
      assert.match(policy, /style-src 'self' 'unsafe-inline'/);
      assert.match(policy, /frame-ancestors 'none'/);
      // 只有样式放宽内联；脚本不得出现 unsafe-inline / unsafe-eval，也不得指向外部来源。
      assert.doesNotMatch(policy, /script-src/);
      assert.doesNotMatch(policy, /unsafe-eval/);
      assert.doesNotMatch(policy, /https?:/);
    }
  });

  it("HEAD 只返回响应头", async () => {
    await deploy();
    const response = await get("/admin", "HEAD");
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("content-length"), String(Buffer.byteLength(INDEX_HTML)));
  });

  it("带哈希的资源长期缓存，缺失的资源返回 404 而不是入口页", async () => {
    await deploy();
    const asset = await get("/admin/assets/app-abc123.js");
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.match(asset.headers.get("content-type") ?? "", /javascript/);
    assert.equal((await get("/admin/assets/missing.js")).status, 404);
    assert.equal((await get("/admin/favicon.ico")).status, 404);
  });

  it("不允许通过编码路径读取管理页目录之外的文件", async () => {
    await deploy();
    for (const path of [
      "/admin/assets/%2e%2e/%2e%2e/outside.txt",
      "/admin/%2e%2e/outside.txt",
      "/admin/..%2Foutside.txt",
    ]) {
      const response = await get(path);
      assert.notEqual(response.status, 200, path);
      assert.ok(!(await response.text()).includes("outside"), path);
    }
  });

  it("目录不存在时页面路由返回 404，接口不受影响", async () => {
    const page = await get("/admin");
    assert.equal(page.status, 404);
    assert.match(await page.text(), /管理页未部署/);
    assert.equal((await callAdmin(testHub, "GET", "/overview")).status, 200);
  });

  it("页面路由只接受 GET 与 HEAD，未知接口路径返回 JSON 404", async () => {
    await deploy();
    assert.equal((await get("/admin", "POST")).status, 404);
    const unknown = await callAdmin(testHub, "GET", "/no-such-endpoint");
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.success, false);
  });

  it("管理页不影响更新源与分享落地页的原有路径", async () => {
    await deploy();
    await writeFile(join(testHub.hub.paths.staticDir, "latest.yml"), "version: 1\n");
    assert.equal((await get("/latest.yml")).status, 200);
    assert.equal((await get("/healthz")).status, 200);
  });
});
