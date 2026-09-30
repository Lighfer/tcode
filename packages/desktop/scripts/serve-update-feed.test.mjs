import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createUpdateFeedServer } from "./serve-update-feed.mjs";

const INSTALLER_NAME = "TCode-0.0.7-win-x64.exe";
const MANIFEST_TEXT = "version: 0.0.7\n";

async function startFeedServer(t) {
  const root = await mkdtemp(join(tmpdir(), "tcode-feed-"));
  const feedDir = join(root, "feed");
  await mkdir(join(feedDir, "sub"), { recursive: true });
  await writeFile(join(root, "secret.txt"), "secret");
  await writeFile(join(feedDir, "latest.yml"), MANIFEST_TEXT);
  const installer = Buffer.from(Array.from({ length: 1024 }, (_, index) => index % 251));
  await writeFile(join(feedDir, INSTALLER_NAME), installer);

  const server = createUpdateFeedServer(feedDir);
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolveClose) => server.close(resolveClose));
    await rm(root, { recursive: true, force: true });
  });
  return { port: server.address().port, installer };
}

// fetch 会规范化 `..` 与 `%2e%2e`，路径穿越用例必须按原样发送请求行。
function send(port, path, { method = "GET", headers = {} } = {}) {
  return new Promise((resolveResponse, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () =>
        resolveResponse({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        }),
      );
    });
    req.on("error", reject);
    req.end();
  });
}

test("返回 manifest 与安装包的完整内容", async (t) => {
  const { port, installer } = await startFeedServer(t);

  const manifest = await send(port, "/latest.yml");
  assert.equal(manifest.status, 200);
  assert.equal(manifest.body.toString(), MANIFEST_TEXT);
  assert.match(manifest.headers["content-type"], /^text\/yaml/);

  const exe = await send(port, `/${INSTALLER_NAME}`);
  assert.equal(exe.status, 200);
  assert.deepEqual(exe.body, installer);
  assert.equal(exe.headers["content-length"], String(installer.length));
  assert.equal(exe.headers["content-type"], "application/octet-stream");
});

test("忽略 electron-updater 追加的防缓存查询串", async (t) => {
  const { port } = await startFeedServer(t);

  const response = await send(port, "/latest.yml?noCache=1k3m7vvhd");

  assert.equal(response.status, 200);
  assert.equal(response.body.toString(), MANIFEST_TEXT);
});

test("HEAD 只返回头部", async (t) => {
  const { port, installer } = await startFeedServer(t);

  const response = await send(port, `/${INSTALLER_NAME}`, { method: "HEAD" });

  assert.equal(response.status, 200);
  assert.equal(response.headers["content-length"], String(installer.length));
  assert.equal(response.body.length, 0);
});

test("不存在的文件与目录返回 404，不回退成页面", async (t) => {
  const { port } = await startFeedServer(t);

  for (const path of ["/preview.yml", "/sub", "/sub/", "/index.html", "/"]) {
    const response = await send(port, path);
    assert.equal(response.status, 404, path);
    assert.equal(response.body.toString(), "Not Found", path);
  }
});

test("拒绝越出发布目录的路径", async (t) => {
  const { port } = await startFeedServer(t);

  for (const path of [
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/..%2fsecret.txt",
    "/sub/../../secret.txt",
    "/..%5csecret.txt",
  ]) {
    const response = await send(port, path);
    assert.equal(response.status, 404, path);
    assert.notEqual(response.body.toString(), "secret", path);
  }
});

test("畸形的百分号编码返回 400", async (t) => {
  const { port } = await startFeedServer(t);

  const response = await send(port, "/%zz");

  assert.equal(response.status, 400);
});

test("只允许 GET 和 HEAD", async (t) => {
  const { port } = await startFeedServer(t);

  const response = await send(port, "/latest.yml", { method: "POST" });

  assert.equal(response.status, 405);
  assert.equal(response.headers.allow, "GET, HEAD");
});

test("不声明 Range 支持，带 Range 的请求返回完整内容", async (t) => {
  const { port, installer } = await startFeedServer(t);

  const response = await send(port, `/${INSTALLER_NAME}`, { headers: { Range: "bytes=0-3" } });

  assert.equal(response.status, 200);
  assert.equal(response.headers["accept-ranges"], undefined);
  assert.deepEqual(response.body, installer);
});
