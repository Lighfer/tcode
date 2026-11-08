// 已安装运行时校验失败时必须带稳定原因码，供设置页说明失败原因；
// 约定见 computer-use-plugin.spec.md「运行时校验的失败原因码」。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  ComputerUseRuntimeError,
  isComputerUseRuntimeError,
  resolveInstalledComputerUseRuntime,
} from "./plugin-runtime.js";
import {
  prepareComputerUseFixture,
  removeComputerUseFixtures,
} from "../../apps/tcode-hub/test/zipFixtures.ts";

const fixture = await prepareComputerUseFixture();
const source = fixture.root;

// 各用例的沙箱目录都放在夹具目录里，测试结束时随夹具一并清理。
after(removeComputerUseFixtures);

const manifest = JSON.parse(await readFile(join(source, "computer-use-runtime.json"), "utf8"));
const options = {
  platform: "win32",
  arch: "x64",
  electronVersion: manifest.electronVersion,
  clientVersion: manifest.minimumClientVersion,
};
let sandboxSequence = 0;

async function sandbox(label) {
  const dir = join(fixture.scratch, "codes", `${label}-${(sandboxSequence += 1)}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

// 完整副本由后两个“改动后恢复”的用例共用，避免重复复制整个安装包。
// 复制必须在注册第一个用例之前完成：用例之间再 await，会让根级清理钩子在用例队列暂时清空时提前触发，
// 夹具被删除后复制和后续用例都会读到不存在的文件。
const full = await sandbox("full");
await cp(source, full, { recursive: true });

async function failureOf(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(isComputerUseRuntimeError(error), `应抛出带原因码的错误，实际：${String(error)}`);
    return error;
  }
  return assert.fail("预期校验失败，但校验通过");
}

test("平台、客户端版本与 Electron 失败携带原因码和版本事实，措辞保持不变", async () => {
  const platform = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: source, arch: "arm64" }),
  );
  assert.equal(platform.code, "platform_unsupported");
  assert.match(platform.message, /Windows x64/);

  const client = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: source, clientVersion: "0.0.0" }),
  );
  assert.equal(client.code, "client_version_unsupported");
  assert.match(client.message, /客户端版本/);
  assert.deepEqual(client.details, {
    pluginVersion: manifest.pluginVersion,
    minimumClientVersion: manifest.minimumClientVersion,
  });

  const electron = await failureOf(
    resolveInstalledComputerUseRuntime({
      ...options,
      pluginRoot: source,
      electronVersion: "1.0.0",
    }),
  );
  assert.equal(electron.code, "electron_incompatible");
  assert.match(electron.message, /Electron/);
  assert.deepEqual(electron.details, {
    pluginVersion: manifest.pluginVersion,
    requiredElectronVersion: manifest.electronVersion,
  });

  assert.ok(client instanceof Error);
  assert.ok(client instanceof ComputerUseRuntimeError);
  assert.equal(client.name, "ComputerUseRuntimeError");
});

test("安装目录或清单缺失归为 package_unavailable，原始错误只留在 cause", async () => {
  const missingRoot = join(await sandbox("missing"), "不存在的插件目录");
  const missing = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: missingRoot }),
  );
  assert.equal(missing.code, "package_unavailable");
  assert.ok(missing.cause, "原始文件系统错误应保留在 cause 中");
  // 提示文本与版本事实不能带出本机路径。
  assert.ok(!missing.message.includes(missingRoot));
  assert.ok(!JSON.stringify(missing.details ?? {}).includes(missingRoot));

  const emptyRoot = await sandbox("no-manifest");
  const noManifest = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: emptyRoot }),
  );
  assert.equal(noManifest.code, "package_unavailable");
  assert.ok(!noManifest.message.includes(emptyRoot));
});

test("安装目录无效与清单路径逃逸归为 package_invalid", async () => {
  const relative = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: "relative/plugin" }),
  );
  assert.equal(relative.code, "package_invalid");

  const fileRoot = join(await sandbox("file-root"), "not-a-directory");
  await writeFile(fileRoot, "文件不是安装目录");
  const notDirectory = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: fileRoot }),
  );
  assert.equal(notDirectory.code, "package_invalid");

  const escapeRoot = await sandbox("escape");
  await writeFile(
    join(escapeRoot, "computer-use-runtime.json"),
    JSON.stringify({ ...manifest, runtimeEntry: "../outside.mjs" }),
  );
  const escaped = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: escapeRoot }),
  );
  assert.equal(escaped.code, "package_invalid");
});

test("清单无法解析或不符合契约归为 manifest_incompatible", async () => {
  const brokenRoot = await sandbox("manifest-broken");
  await writeFile(join(brokenRoot, "computer-use-runtime.json"), "{ 不是 JSON");
  const broken = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: brokenRoot }),
  );
  assert.equal(broken.code, "manifest_incompatible");

  const schemaRoot = await sandbox("manifest-schema");
  await writeFile(
    join(schemaRoot, "computer-use-runtime.json"),
    JSON.stringify({ ...manifest, schemaVersion: 99 }),
  );
  const schema = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: schemaRoot }),
  );
  assert.equal(schema.code, "manifest_incompatible");
});

test("必需入口缺少完整性哈希归为 integrity_failed", async () => {
  const root = await sandbox("entry-hash");
  const files = { ...manifest.files };
  delete files[manifest.runtimeEntry];
  await writeFile(join(root, "computer-use-runtime.json"), JSON.stringify({ ...manifest, files }));
  const failure = await failureOf(
    resolveInstalledComputerUseRuntime({ ...options, pluginRoot: root }),
  );
  assert.equal(failure.code, "integrity_failed");
});

test("已登记文件被篡改归为 integrity_failed，文件缺失归为 package_unavailable", async () => {
  const target = join(full, manifest.sdkEntry);
  const original = await readFile(target);
  try {
    await writeFile(target, "/* 已篡改 */");
    const tampered = await failureOf(
      resolveInstalledComputerUseRuntime({ ...options, pluginRoot: full }),
    );
    assert.equal(tampered.code, "integrity_failed");
    assert.match(tampered.message, /完整性/);

    // 清单登记的文件不存在：无法读取，不是内容被改动。用改名模拟缺失，结束后改回。
    const parked = `${target}.parked`;
    await rename(target, parked);
    try {
      const removed = await failureOf(
        resolveInstalledComputerUseRuntime({ ...options, pluginRoot: full }),
      );
      assert.equal(removed.code, "package_unavailable");
      assert.ok(!removed.message.includes(full), "提示文本不得带出本机路径");
    } finally {
      await rename(parked, target);
    }
  } finally {
    await writeFile(target, original);
  }
  const restored = await resolveInstalledComputerUseRuntime({ ...options, pluginRoot: full });
  assert.equal(restored.pluginVersion, manifest.pluginVersion);
});

test("插件描述与运行时清单不一致分别归为 version_mismatch 与 package_invalid", async () => {
  const descriptorPath = join(full, ".tcode-plugin/plugin.json");
  const manifestPath = join(full, "computer-use-runtime.json");
  const originalDescriptor = await readFile(descriptorPath);
  const originalManifest = await readFile(manifestPath);
  // 描述文件本身受清单哈希保护：同步更新哈希，才能让校验推进到版本比较。
  async function rewriteDescriptor(patch) {
    const bytes = Buffer.from(
      JSON.stringify({ ...JSON.parse(originalDescriptor.toString("utf8")), ...patch }, null, 2),
    );
    await writeFile(descriptorPath, bytes);
    const next = JSON.parse(originalManifest.toString("utf8"));
    next.files[".tcode-plugin/plugin.json"] = createHash("sha256").update(bytes).digest("hex");
    await writeFile(manifestPath, JSON.stringify(next));
  }
  try {
    await rewriteDescriptor({ version: "9.9.9" });
    const version = await failureOf(
      resolveInstalledComputerUseRuntime({ ...options, pluginRoot: full }),
    );
    assert.equal(version.code, "version_mismatch");

    await rewriteDescriptor({ name: "other-plugin" });
    const name = await failureOf(
      resolveInstalledComputerUseRuntime({ ...options, pluginRoot: full }),
    );
    assert.equal(name.code, "package_invalid");
  } finally {
    await writeFile(descriptorPath, originalDescriptor);
    await writeFile(manifestPath, originalManifest);
  }
});

test("isComputerUseRuntimeError 只按名称与原因码识别，容忍多份模块副本", () => {
  assert.equal(
    isComputerUseRuntimeError({ name: "ComputerUseRuntimeError", code: "integrity_failed" }),
    true,
  );
  assert.equal(isComputerUseRuntimeError(new Error("普通错误")), false);
  assert.equal(isComputerUseRuntimeError({ name: "ComputerUseRuntimeError", code: 1 }), false);
  assert.equal(isComputerUseRuntimeError(undefined), false);
});
