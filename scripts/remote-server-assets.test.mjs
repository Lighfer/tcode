import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRemoteComponentDefinitions } from "./prepare-prebuilds.mjs";

test("远端 Server 按平台打包已外置的系统凭据库和许可，不沿用只有 CJS 的共享目录", () => {
  const roots = new Set();
  for (const platform of ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64"]) {
    const server = buildRemoteComponentDefinitions(platform).find(
      ({ id }) => id === "server-bundle",
    );
    const abi = platform.startsWith("linux-") ? platform + "-gnu" : platform;
    assert.equal(server.mount, "server");
    assert.deepEqual(server.requiredPaths, [
      "tcode-server.cjs",
      "THIRD-PARTY-NOTICES.md",
      "node_modules/@napi-rs/keyring/package.json",
      "node_modules/@napi-rs/keyring/index.js",
      `node_modules/@napi-rs/keyring-${abi}/package.json`,
      `node_modules/@napi-rs/keyring-${abi}/keyring.${abi}.node`,
    ]);
    roots.add(server.sourcePath);
  }
  assert.equal(roots.size, 4);
});
