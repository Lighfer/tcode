import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { loadBuiltinProviderConfig } from "../../../scripts/builtin-provider-config.mjs";
import { SERVER_CREDENTIAL_FORMAT } from "../src/contracts.js";
import { isTargetSpecificPackage, stageRelease } from "../src/packaging/stage.js";
import { DataRootLock } from "../src/runtime/lock.js";
import { resolveServerLayout } from "../src/runtime/paths.js";
import { ReleaseManager } from "../src/runtime/releaseManager.js";
import tsupConfig, { SERVER_CLI_DEFINES } from "../tsup.config.js";

async function createTempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tcode-server-cli-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function createStageFixture(root: string) {
  const distDir = join(root, "dist");
  const nodeModulesDir = join(root, "node_modules");
  const outputDir = join(root, "output");
  await mkdir(distDir, { recursive: true });
  await mkdir(join(nodeModulesDir, "fake-runtime-dep"), { recursive: true });
  await writeFile(
    join(nodeModulesDir, "fake-runtime-dep/package.json"),
    JSON.stringify({ name: "fake-runtime-dep", version: "1.0.0" }),
    "utf8",
  );
  await writeFile(
    join(distDir, "server-cli.js"),
    'import "fake-runtime-dep";\nconsole.log("cli");\n',
    "utf8",
  );
  await writeFile(join(distDir, "server-core.js"), "console.log('core');\n", "utf8");
  const agentBundlePath = join(root, "tcode.cjs");
  await writeFile(agentBundlePath, "module.exports = {};\n", "utf8");
  const nodeBinaryPath = join(root, "node.bin");
  await writeFile(nodeBinaryPath, "fake-node", "utf8");
  return {
    distDir,
    agentBundlePath,
    nodeBinaryPath,
    workspaceNodeModulesDir: nodeModulesDir,
    outputDir,
    archive: false,
    notices: {
      thirdParty: "third-party-notice",
      node: "node-license",
      nodeSource: '{"version":"22.16.0"}\n',
    },
  };
}

test("isTargetSpecificPackage 仅放行目标平台对应的 @napi-rs/keyring 与 opentui 原生包", () => {
  assert.equal(isTargetSpecificPackage("@napi-rs/keyring-linux-x64-gnu", "linux-x64"), true);
  assert.equal(isTargetSpecificPackage("@napi-rs/keyring-win32-x64-msvc", "linux-x64"), false);
  assert.equal(isTargetSpecificPackage("@napi-rs/keyring-linux-arm64-gnu", "linux-x64"), false);
  assert.equal(isTargetSpecificPackage("@napi-rs/keyring-win32-x64-msvc", "win32-x64"), true);
  assert.equal(isTargetSpecificPackage("@napi-rs/keyring-darwin-arm64", "darwin-arm64"), true);
  assert.equal(isTargetSpecificPackage("@mbears/opentui-core-win32-x64", "linux-x64"), false);
  assert.equal(isTargetSpecificPackage("hono", "linux-x64"), true);
});

test("stageRelease 写入 tcodeCredentialFormat=2，Windows 必须包含 tcode-runtime-host.exe 且拆分 tools 组件路径", async (t) => {
  const root = await createTempDir(t);
  const fixture = await createStageFixture(root);
  const toolsDir = join(root, "tools");
  await mkdir(join(toolsDir, "ripgrep"), { recursive: true });
  await mkdir(join(toolsDir, "ugrep"), { recursive: true });
  await writeFile(join(toolsDir, "ripgrep/rg.exe"), "rg", "utf8");
  await writeFile(join(toolsDir, "ripgrep/THIRD-PARTY-NOTICES.txt"), "notice", "utf8");
  await writeFile(join(toolsDir, "ripgrep/SOURCES.json"), "{}\n", "utf8");
  await writeFile(join(toolsDir, "ugrep/ugrep.exe"), "ugrep", "utf8");
  await writeFile(join(toolsDir, "ugrep/THIRD-PARTY-NOTICES.txt"), "notice", "utf8");
  await writeFile(join(toolsDir, "ugrep/SOURCES.json"), "{}\n", "utf8");

  await assert.rejects(
    stageRelease({
      target: "win32-x64",
      appVersion: "0.0.22-test",
      nativeToolsDir: toolsDir,
      ...fixture,
    }),
    /runtime-host|ENOENT/,
  );

  await mkdir(join(toolsDir, "runtime-host"), { recursive: true });
  await writeFile(join(toolsDir, "runtime-host/tcode-runtime-host.exe"), "runtime-host", "utf8");

  const staged = await stageRelease({
    target: "win32-x64",
    appVersion: "0.0.22-test",
    nativeToolsDir: toolsDir,
    ...fixture,
  });

  const pkg = JSON.parse(await readFile(join(staged.releaseDir, "runtime/package.json"), "utf8"));
  assert.equal(pkg.tcodeCredentialFormat, SERVER_CREDENTIAL_FORMAT);
  assert.equal(
    await readFile(
      join(staged.releaseDir, "runtime/tools/runtime-host/tcode-runtime-host.exe"),
      "utf8",
    ),
    "runtime-host",
  );

  const manifest = JSON.parse(await readFile(join(staged.releaseDir, "manifest.json"), "utf8")) as {
    components: Array<{ id: string; paths: string[] }>;
  };
  const serverRuntime = manifest.components.find((c) => c.id === "server-runtime");
  const nativeSearch = manifest.components.find((c) => c.id === "native-search-tools");
  assert.ok(serverRuntime?.paths.includes("runtime/tools/runtime-host"));
  assert.deepEqual(nativeSearch?.paths, ["runtime/tools/ripgrep", "runtime/tools/ugrep"]);
});

test("ReleaseManager.assertCredentialCompatibility 阻止含 enc:v2 凭据时回滚到不兼容版本，pruneReleases 保留活跃版本并清理旧目录", async (t) => {
  const root = await createTempDir(t);
  const serverRoot = join(root, ".tcode/server");
  const layout = resolveServerLayout(serverRoot);
  const manager = new ReleaseManager(layout);
  await manager.ensure();

  const createFakeRelease = async (id: string, format?: number) => {
    const releaseDir = join(layout.releasesDir, id);
    await mkdir(join(releaseDir, "runtime"), { recursive: true });
    await writeFile(
      join(releaseDir, "runtime/package.json"),
      JSON.stringify({
        name: id,
        ...(format === undefined ? {} : { tcodeCredentialFormat: format }),
      }),
      "utf8",
    );
    return { version: "0.0.22", releaseDir };
  };

  const relOld = await createFakeRelease("rel-old");
  const relPrev = await createFakeRelease("rel-prev", SERVER_CREDENTIAL_FORMAT);
  const relCur = await createFakeRelease("rel-cur", SERVER_CREDENTIAL_FORMAT);
  const relUnused = await createFakeRelease("rel-unused", SERVER_CREDENTIAL_FORMAT);
  const pruningResidue = join(layout.releasesDir, ".pruning-stale");
  await mkdir(pruningResidue, { recursive: true });

  await mkdir(join(layout.dataBaseDir, ".tcode/v2"), { recursive: true });
  await writeFile(
    join(layout.dataBaseDir, ".tcode/v2/credentials.json"),
    JSON.stringify({ tok: "enc:v2:os:abc" }),
    "utf8",
  );

  await assert.rejects(
    manager.restoreCurrent(relOld),
    (error: unknown) => (error as { code?: string }).code === "CREDENTIAL_ROLLBACK_INCOMPATIBLE",
  );
  await manager.restoreCurrent(relCur);
  await manager.pruneReleases(relPrev);

  await assert.doesNotReject(stat(relCur.releaseDir));
  await assert.doesNotReject(stat(relPrev.releaseDir));
  await assert.rejects(stat(relUnused.releaseDir));
  await assert.rejects(stat(pruningResidue));
});

test("DataRootLock 支持获取、识别、丢失探测及同 PID 过期锁清理", async (t) => {
  const root = await createTempDir(t);
  const lockPath = join(root, "run/server.lock");
  const lock = new DataRootLock(lockPath);
  await lock.acquire();
  const active = await lock.inspect();
  assert.equal(active.state, "active");
  assert.equal(await lock.readLoss(), null);

  await lock.release();
  assert.equal((await lock.inspect()).state, "missing");

  await mkdir(join(root, "run"), { recursive: true });
  await writeFile(
    lockPath,
    JSON.stringify({ pid: process.pid, ownerToken: "stale-non-held-token" }),
    "utf8",
  );
  assert.equal((await lock.inspect()).state, "stale");
  await lock.acquire();
  assert.equal((await lock.inspect()).state, "active");
  await lock.release();
});

test("tcode-server-cli tsup config 外置 @napi-rs/keyring 且内嵌正确 Built-in provider 配置", async () => {
  const expected = await loadBuiltinProviderConfig();
  assert.equal(
    JSON.parse(SERVER_CLI_DEFINES.__TCODE_BUILTIN_PROVIDER_CONFIG_JSON__),
    expected.content,
  );
  const resolved = typeof tsupConfig === "function" ? await tsupConfig({}) : tsupConfig;
  const entry = Array.isArray(resolved) ? resolved[0]! : resolved;
  assert.ok(Array.isArray(entry.external) && entry.external.includes("@napi-rs/keyring"));
});
