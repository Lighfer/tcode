import assert from "node:assert/strict";
import test from "node:test";
import {
  createOfficialMcpTrustedOriginRegistry,
  isOfficialMcpOriginTrusted,
} from "./official-mcp-auth.js";
import { DEFAULT_TCODE_ENDPOINT_ORIGIN } from "./tcodeEndpoint.js";

const INTERNET_OFFICIAL_ORIGINS = [
  "https://api.z.ai",
  "https://z.ai",
  "https://open.bigmodel.cn",
  "https://bigmodel.cn",
];

async function isTrusted(
  resolveTCodeApiOrigin: () => string | undefined,
  origin: string,
  devTrustedOriginsRaw?: string,
) {
  const registry = createOfficialMcpTrustedOriginRegistry({
    devTrustedOriginsRaw,
    resolveTCodeApiOrigin,
  });
  return registry.isTrusted({ mcpKey: "web-search-prime", origin, pluginId: "official-plugin" });
}

test("默认内网端点为 http，官方 MCP 对任何目标都不放行", async () => {
  assert.equal(new URL(DEFAULT_TCODE_ENDPOINT_ORIGIN).protocol, "http:");
  for (const origin of [...INTERNET_OFFICIAL_ORIGINS, DEFAULT_TCODE_ENDPOINT_ORIGIN]) {
    const result = await isTrusted(() => DEFAULT_TCODE_ENDPOINT_ORIGIN, origin);
    assert.equal(result.trusted, false, origin);
  }
});

test("自建端点启用 https 后，互联网官方站点仍因 origin 不一致被拒绝", async () => {
  for (const origin of INTERNET_OFFICIAL_ORIGINS) {
    const result = await isTrusted(() => "https://hub.example.internal", origin);
    assert.deepEqual(result, { detail: "origin_mismatch", trusted: false }, origin);
  }
});

test("解析当前端点失败或缺失时按不可信处理", async () => {
  const unresolved = { detail: "tcode_origin_unresolved", trusted: false };
  assert.deepEqual(await isTrusted(() => undefined, INTERNET_OFFICIAL_ORIGINS[0]!), unresolved);
  assert.deepEqual(
    await isTrusted(() => {
      throw new Error("settings 不可读");
    }, INTERNET_OFFICIAL_ORIGINS[0]!),
    unresolved,
  );
});

test("本地自测开关只放开 http loopback，不能把凭据导向互联网站点", () => {
  const devTrustedOriginsRaw = "http://127.0.0.1:3999, https://api.z.ai";
  const trust = (origin: string) =>
    isOfficialMcpOriginTrusted({
      devTrustedOriginsRaw,
      origin,
      pluginId: "official-plugin",
      tcodeApiOrigin: DEFAULT_TCODE_ENDPOINT_ORIGIN,
    }).trusted;

  assert.equal(trust("http://127.0.0.1:3999"), true);
  assert.equal(trust("http://127.0.0.1:4000"), false);
  assert.equal(trust("https://api.z.ai"), false);
});
