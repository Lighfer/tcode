import assert from "node:assert/strict";
import test from "node:test";
import { validateZipDownloadUrl } from "./zip-source.js";

const HUB_ENV = { TCODE_BASE_URL: "http://192.168.9.164:51234" };

test("https 地址始终允许", () => {
  assert.doesNotThrow(() => validateZipDownloadUrl("https://example.com/p.zip", HUB_ENV));
});

test("http 回环地址允许", () => {
  for (const url of [
    "http://localhost:8080/p.zip",
    "http://127.0.0.1/p.zip",
    "http://[::1]:9/p.zip",
  ]) {
    assert.doesNotThrow(() => validateZipDownloadUrl(url, HUB_ENV), url);
  }
});

test("http 与 TCode 服务端点同源的地址允许（内网 Hub 托管的插件包）", () => {
  assert.doesNotThrow(() =>
    validateZipDownloadUrl("http://192.168.9.164:51234/marketplace/plugins/demo/abc.zip", HUB_ENV),
  );
});

test("http 内网其它主机或同主机其它端口一律拒绝，避免借插件下载探测内网", () => {
  for (const url of [
    "http://192.168.9.165:51234/p.zip",
    "http://192.168.9.164:8080/p.zip",
    "http://10.0.0.1/p.zip",
    "http://example.com/p.zip",
  ]) {
    assert.throws(() => validateZipDownloadUrl(url, HUB_ENV), /must be HTTPS/, url);
  }
});

test("服务端点跟随环境变量覆盖", () => {
  const env = { TCODE_BASE_URL: "http://hub.corp:9000" };
  assert.doesNotThrow(() => validateZipDownloadUrl("http://hub.corp:9000/p.zip", env));
  assert.throws(
    () => validateZipDownloadUrl("http://192.168.9.164:51234/p.zip", env),
    /must be HTTPS/,
  );
});

test("服务端点配置非法时 http 一律拒绝而不是抛出其它错误", () => {
  assert.throws(
    () => validateZipDownloadUrl("http://hub.corp/p.zip", { TCODE_BASE_URL: "not a url" }),
    /must be HTTPS/,
  );
});

test("非法 URL 与非 http(s) 协议被拒绝", () => {
  assert.throws(() => validateZipDownloadUrl("not a url", HUB_ENV), /invalid/);
  assert.throws(
    () => validateZipDownloadUrl("ftp://192.168.9.164:51234/p.zip", HUB_ENV),
    /must be HTTPS/,
  );
  assert.throws(() => validateZipDownloadUrl("file:///etc/passwd", HUB_ENV), /must be HTTPS/);
});
