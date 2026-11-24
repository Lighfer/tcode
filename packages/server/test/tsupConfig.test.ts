import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { loadBuiltinProviderConfig } from "../../../scripts/builtin-provider-config.mjs";
import { REMOTE_SERVER_NATIVE_EXTERNALS } from "../buildRemoteValidation.js";
import { SERVER_HTTP_DEFINES, SERVER_HTTP_EXTERNAL_DEPENDENCIES } from "../tsup.config.js";

test("server tsup config 内嵌正确的 Built-in provider 配置和环境标识", async () => {
  const expected = await loadBuiltinProviderConfig();
  assert.equal(
    JSON.parse(SERVER_HTTP_DEFINES.__TCODE_BUILTIN_PROVIDER_CONFIG_JSON__),
    expected.content,
  );
  assert.equal(JSON.parse(SERVER_HTTP_DEFINES.__TCODE_ENV__), expected.environment);
});

test("HTTP dev bundle 与 remote single-file bundle 均将原生与 CJS 依赖保持为 external", () => {
  for (const dep of [
    "@napi-rs/keyring",
    "ssh2",
    "node-pty",
    "undici",
    "axios",
    "form-data",
    "combined-stream",
    "proxy-from-env",
    "follow-redirects",
    "yazl",
    "yauzl",
    "node-forge",
    "yaml",
  ]) {
    assert.ok(SERVER_HTTP_EXTERNAL_DEPENDENCIES.includes(dep), `缺少 HTTP external: ${dep}`);
  }
  assert.ok(REMOTE_SERVER_NATIVE_EXTERNALS.includes("@napi-rs/keyring"));
});

test("packages/server/package.json 显式声明所有 HTTP external 运行时依赖", () => {
  const packageJsonPath = resolve(import.meta.dirname, "../package.json");
  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
    dependencies?: Record<string, string>;
  };
  const declared = new Set(Object.keys(packageJson.dependencies ?? {}));
  for (const dep of SERVER_HTTP_EXTERNAL_DEPENDENCIES) {
    assert.ok(declared.has(dep), `package.json dependencies 缺少 ${dep}`);
  }
});
