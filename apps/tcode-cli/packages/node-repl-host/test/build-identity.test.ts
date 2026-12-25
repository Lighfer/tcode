import assert from "node:assert/strict";
import test from "node:test";
import { createBuildIdentity } from "../scripts/build.mjs";

test("构建身份保留 cuaHelperBuildId 并写入 server.js 的精确 SHA-256", () => {
  const serverBundle = Buffer.from("console.log('node-repl-server');\n", "utf8");
  const identity = createBuildIdentity({
    bundled: serverBundle,
    cuaHelperBuildId: "build-123",
  });

  assert.deepEqual(identity, {
    cuaHelperBuildId: "build-123",
    serverSha256: "f607c8758383ec951f428f11f55ee5452c7398b4136bc2accd9dec8399ebed7d",
  });
  assert.match(identity.serverSha256, /^[0-9a-f]{64}$/u);
});

test("server.js 内容变化时同版本构建身份随之变化，空 build id 仍计算摘要", () => {
  const first = createBuildIdentity({
    bundled: Buffer.from("first bundle", "utf8"),
    cuaHelperBuildId: "",
  });
  const second = createBuildIdentity({
    bundled: Buffer.from("second bundle", "utf8"),
    cuaHelperBuildId: "",
  });

  assert.equal(first.cuaHelperBuildId, "");
  assert.equal(second.cuaHelperBuildId, "");
  assert.notEqual(first.serverSha256, second.serverSha256);
  assert.equal(
    createBuildIdentity({ bundled: Buffer.alloc(0), cuaHelperBuildId: "" }).serverSha256,
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
});
