import assert from "node:assert/strict";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { resolveInstalledComputerUseRuntime } from "./plugin-runtime.js";
import { prepareComputerUseFixture } from "../../apps/tcode-hub/test/zipFixtures.ts";

const fixture = await prepareComputerUseFixture();
const source = fixture.root;
const options = {
  platform: "win32",
  arch: "x64",
  electronVersion: "41.0.3",
  clientVersion: "0.0.11",
};

test("完整安装包返回唯一的已校验运行时描述", async () => {
  const descriptor = await resolveInstalledComputerUseRuntime({ ...options, pluginRoot: source });
  assert.equal(descriptor.pluginId, "computer-use@tcode-hub");
  assert.equal(descriptor.pluginVersion, fixture.version);
  assert.ok(descriptor.runtimeEntry.endsWith("computer-use.mjs"));
  assert.ok(descriptor.helperEntry.endsWith("windows-helper.js"));
});

test("拒绝版本不兼容、错误平台和文件篡改", async () => {
  await assert.rejects(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: source, clientVersion: "0.0.10" }),
    /客户端版本/,
  );
  await assert.rejects(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: source, arch: "arm64" }),
    /Windows x64/,
  );
  await assert.rejects(
    resolveInstalledComputerUseRuntime({
      ...options,
      pluginRoot: source,
      electronVersion: "42.0.0",
    }),
    /Electron/,
  );
  const root = resolve(".agent-runtime/tests/computer-use/tamper", String(Date.now()));
  await mkdir(root, { recursive: true });
  await cp(source, root, { recursive: true });
  await writeFile(`${root}/scripts/computer-use-client.mjs`, "/* 已篡改 */");
  await assert.rejects(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: root }),
    /完整性/,
  );
});

test("拒绝清单中的目录逃逸和缺失的必需入口", async () => {
  const root = resolve(".agent-runtime/tests/computer-use/manifest", String(Date.now()));
  await mkdir(root, { recursive: true });
  const manifest = JSON.parse(await readFile(`${source}/computer-use-runtime.json`, "utf8"));
  await writeFile(
    `${root}/computer-use-runtime.json`,
    JSON.stringify({ ...manifest, runtimeEntry: "../outside.mjs" }),
  );
  await assert.rejects(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: root }),
    /路径/,
  );
});
