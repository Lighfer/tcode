import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
  buildRuntimeTCodeApiUrl,
  buildTCodeEndpointUrls,
  DEFAULT_TCODE_ENDPOINT_ORIGIN,
  normalizeTCodeEndpointOrigin,
  resolveRuntimeTCodeEndpointOrigin,
  rewriteTCodeEndpointUrl,
} from "./tcodeEndpoint.js";

test("默认端点是内网 Hub，且与自动更新源同源", async () => {
  const { TCODE_RELEASES_URL } = (await import(
    pathToFileURL(resolve(import.meta.dirname, "../../desktop/scripts/update-feed.mjs")).href
  )) as { TCODE_RELEASES_URL: string };
  assert.equal(new URL(TCODE_RELEASES_URL).origin, DEFAULT_TCODE_ENDPOINT_ORIGIN);
});

test("默认端点不再指向任何公网官方域名", () => {
  assert.doesNotMatch(new URL(DEFAULT_TCODE_ENDPOINT_ORIGIN).hostname, /(?:^|\.)z\.ai$/u);
});

test("环境变量可以覆盖默认端点，TCODE_BASE_URL 优先于 TCODE_ENDPOINT_ORIGIN", () => {
  assert.equal(resolveRuntimeTCodeEndpointOrigin({}), DEFAULT_TCODE_ENDPOINT_ORIGIN);
  assert.equal(
    resolveRuntimeTCodeEndpointOrigin({
      TCODE_ENDPOINT_ORIGIN: "http://hub.internal:8080/ignored",
    }),
    "http://hub.internal:8080",
  );
  assert.equal(
    resolveRuntimeTCodeEndpointOrigin({
      TCODE_BASE_URL: "https://hub.example.internal",
      TCODE_ENDPOINT_ORIGIN: "http://other.internal",
    }),
    "https://hub.example.internal",
  );
});

test("接口地址与分享回调地址都基于同一个端点来源", () => {
  const env = { TCODE_BASE_URL: "http://hub.internal:8080" };
  assert.equal(
    buildRuntimeTCodeApiUrl(env, "/api/v1/client/configs"),
    "http://hub.internal:8080/api/v1/client/configs",
  );
  assert.deepEqual(buildTCodeEndpointUrls("http://hub.internal:8080/"), {
    origin: "http://hub.internal:8080",
    apiBaseUrl: "http://hub.internal:8080/api/v1",
    webShareCallbackUrl: "http://hub.internal:8080/cn/share/callback",
  });
});

test("端点只接受 http/https，空值直接报错", () => {
  assert.throws(
    () => normalizeTCodeEndpointOrigin("ftp://hub.internal"),
    /must use http or https/u,
  );
  assert.throws(() => normalizeTCodeEndpointOrigin("  "), /is empty/u);
});

test("默认端点的地址在配置了其它端点时被改写，其它来源保持不变", () => {
  const original = `${DEFAULT_TCODE_ENDPOINT_ORIGIN}/api/v1/client/scenes?a=1#x`;
  assert.equal(
    rewriteTCodeEndpointUrl(original, "http://hub.internal:8080"),
    "http://hub.internal:8080/api/v1/client/scenes?a=1#x",
  );
  assert.equal(
    rewriteTCodeEndpointUrl("https://api.example.com/v1/models", "http://hub.internal:8080"),
    "https://api.example.com/v1/models",
  );
  assert.equal(rewriteTCodeEndpointUrl(original, DEFAULT_TCODE_ENDPOINT_ORIGIN), original);
});
