import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createDesktopNativePackagePrunePatterns,
  findDesktopNativePackageViolations,
  parseAsarListWithPackState,
} from "./desktop-native-package-policy.mjs";

test("裁剪 Canvas、node-pty 安装产物与非目标平台 prebuild/@napi-rs/keyring", () => {
  const patterns = createDesktopNativePackagePrunePatterns("darwin-arm64");
  assert.ok(patterns.includes("!node_modules/@napi-rs/canvas/**"));
  assert.ok(patterns.includes("!node_modules/@napi-rs/canvas-*/**"));
  assert.ok(patterns.includes("!node_modules/@lydell/node-pty-*/**"));
  assert.ok(patterns.includes("!node_modules/node-pty/build/**"));
  assert.ok(patterns.includes("!node_modules/node-pty/bin/**"));
  assert.ok(patterns.includes("!node_modules/node-pty/prebuilds/darwin-x64/**"));
  assert.ok(patterns.includes("!node_modules/node-pty/prebuilds/win32-arm64/**"));
  assert.equal(patterns.includes("!node_modules/node-pty/prebuilds/darwin-arm64/**"), false);

  const linuxArmPatterns = createDesktopNativePackagePrunePatterns("linux-arm64");
  assert.ok(linuxArmPatterns.includes("!node_modules/@napi-rs/keyring-win32-x64-msvc/**"));
  assert.equal(
    linuxArmPatterns.includes("!node_modules/@napi-rs/keyring-linux-arm64-gnu/**"),
    false,
  );
});

test("仅保留目标平台 @napi-rs/keyring 与 node-pty prebuild，接受正确 unpack 的原生库", () => {
  const validEntries = parseAsarListWithPackState(
    [
      "unpack : /node_modules/node-pty/prebuilds/darwin-arm64/pty.node",
      "unpack : /node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper",
      "pack   : /node_modules/node-pty/package.json",
    ].join("\n"),
  );
  assert.deepEqual(findDesktopNativePackageViolations(validEntries, "darwin-arm64"), []);

  const validWinKeyring = parseAsarListWithPackState(
    [
      "unpack : /node_modules/@napi-rs/keyring-win32-x64-msvc/keyring.win32-x64-msvc.node",
      "pack   : /node_modules/@napi-rs/keyring-win32-x64-msvc/package.json",
    ].join("\n"),
  );
  assert.deepEqual(findDesktopNativePackageViolations(validWinKeyring, "win32-x64"), []);
});

test("拒绝跨平台 @napi-rs/keyring、Canvas、node-pty 与留在 asar payload 的原生库", () => {
  const badEntries = parseAsarListWithPackState(
    [
      "pack   : \\node_modules\\@napi-rs\\canvas-win32-x64-msvc\\skia.node",
      "unpack : /node_modules/@lydell/node-pty-linux-x64/prebuilds/linux-x64/pty.node",
      "unpack : /node_modules/node-pty/build/Release/pty.node",
      "unpack : /node_modules/node-pty/prebuilds/win32-x64/pty.node",
      "pack   : /node_modules/node-pty/prebuilds/darwin-arm64/pty.node",
    ].join("\n"),
  );
  const violations = findDesktopNativePackageViolations(badEntries, "darwin-arm64");
  assert.equal(violations.length, 5);

  const wrongKeyring = findDesktopNativePackageViolations(
    [
      {
        packState: "unpack",
        path: "/node_modules/@napi-rs/keyring-win32-x64-msvc/keyring.win32-x64-msvc.node",
      },
    ],
    "linux-arm64",
  );
  assert.equal(wrongKeyring.length, 1);
  assert.match(wrongKeyring[0] ?? "", /keyring/);
});
