import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { DEFAULT_TCODE_ENDPOINT_ORIGIN } from "@tcode/shared";
import { resolveRemoteCdnBaseUrls } from "./remoteCdn.js";

const ENV_KEYS = ["TCODE_CDN_BASE_URL", "TCODE_BASE_URL", "TCODE_ENDPOINT_ORIGIN"] as const;
let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

test("未配置任何来源时，远程运行时资产默认取自内网 Hub", () => {
  assert.deepEqual(resolveRemoteCdnBaseUrls({ version: "1.2.3" }), [
    `${DEFAULT_TCODE_ENDPOINT_ORIGIN}/zcode/electron/releases/1.2.3`,
  ]);
});

test("端点环境变量变化时，资产来源随之迁移到新的 Hub", () => {
  process.env.TCODE_BASE_URL = "http://hub.internal:8080/";
  assert.deepEqual(resolveRemoteCdnBaseUrls({ version: "1.2.3" }), [
    "http://hub.internal:8080/zcode/electron/releases/1.2.3",
  ]);
});

test("显式资产源优先于端点，且沿用其原有路径", () => {
  process.env.TCODE_BASE_URL = "http://hub.internal:8080";
  process.env.TCODE_CDN_BASE_URL = "http://mirror.internal/assets/";
  assert.deepEqual(resolveRemoteCdnBaseUrls({ version: "1.2.3" }), [
    "http://mirror.internal/assets/zcode/electron/releases/1.2.3",
  ]);
  assert.deepEqual(resolveRemoteCdnBaseUrls({ overrideBaseUrl: "http://other.internal/x/" }), [
    "http://other.internal/x",
  ]);
});

test("资产源必须是 http 或 https", () => {
  assert.throws(
    () => resolveRemoteCdnBaseUrls({ overrideBaseUrl: "ftp://mirror.internal" }),
    /must use http or https/u,
  );
});
