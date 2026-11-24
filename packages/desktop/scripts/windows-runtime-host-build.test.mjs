import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  isRuntimeHostReady,
  resolveRuntimeHostBuild,
  verifyRuntimeHostPe,
} from "../../../scripts/build-windows-runtime-host.mjs";

const runtimeHostSourceDir = resolve(import.meta.dirname, "../../../scripts/windows-runtime-host");

function createFakePe(arch = "x64", tag = 0) {
  const bytes = Buffer.alloc(128, tag);
  bytes.write("MZ");
  bytes.writeUInt32LE(64, 60);
  bytes.write("PE\0\0", 64);
  bytes.writeUInt16LE(arch === "arm64" ? 0xaa64 : 0x8664, 68);
  return bytes;
}

async function computeExpectedDigest(files) {
  const hash = createHash("sha256");
  for (const name of files) {
    hash.update(await readFile(join(runtimeHostSourceDir, name)));
  }
  return hash.digest("hex");
}

test("Windows MSVC 可用时选择 Visual Studio 17 2022 及对应架构", () => {
  assert.deepEqual(resolveRuntimeHostBuild("x64", "win32", "", { hasMsvc: true }).configureArgs, [
    "-G",
    "Visual Studio 17 2022",
    "-A",
    "x64",
  ]);
  assert.deepEqual(resolveRuntimeHostBuild("arm64", "win32", "", { hasMsvc: true }).configureArgs, [
    "-G",
    "Visual Studio 17 2022",
    "-A",
    "ARM64",
  ]);
  assert.throws(
    () => resolveRuntimeHostBuild("ia32", "win32", "", { hasMsvc: true }),
    /architecture/,
  );
});

test("Windows 回退或显式指定编译器时使用单配置生成器", () => {
  const plan = resolveRuntimeHostBuild("x64", "win32", "x86_64-w64-mingw32-clang++");
  assert.equal(plan.multiConfig, false);
  assert.ok(plan.configureArgs.some((arg) => arg.includes("x86_64-w64-mingw32-clang++")));
});

test("非 Windows 交叉编译显式指定目标 Windows 编译器", () => {
  assert.ok(
    resolveRuntimeHostBuild("x64", "linux").configureArgs.includes("-DCMAKE_SYSTEM_NAME=Windows"),
  );
  assert.ok(
    resolveRuntimeHostBuild("arm64", "linux", "example-clang++").configureArgs.includes(
      "-DCMAKE_CXX_COMPILER=example-clang++",
    ),
  );
});

test("打包 PE 校验拒绝错误架构与损坏镜像", () => {
  const bytes = Buffer.alloc(128);
  bytes.write("MZ");
  bytes.writeUInt32LE(64, 60);
  bytes.write("PE\0\0", 64);
  bytes.writeUInt16LE(0x8664, 68);
  verifyRuntimeHostPe(bytes, "x64");
  assert.throws(() => verifyRuntimeHostPe(bytes, "arm64"), /architecture/);
  assert.throws(() => verifyRuntimeHostPe(Buffer.from("bad"), "x64"), /PE/);
});

test("includeAcceptance 就绪检查将 acceptance.cpp 与 fixture 纳入源码与产物摘要", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "tcode-runtime-host-ready-"));
  try {
    const hostBytes = createFakePe("x64", 1);
    const helperBytes = createFakePe("x64", 2);
    const acceptanceBytes = createFakePe("x64", 3);
    const fixtureBytes = createFakePe("x64", 4);
    await Promise.all([
      writeFile(join(outputDir, "tcode-runtime-host.exe"), hostBytes),
      writeFile(join(outputDir, "tcode-installer-process-helper.exe"), helperBytes),
      writeFile(join(outputDir, "tcode-runtime-host-acceptance.exe"), acceptanceBytes),
      writeFile(join(outputDir, "tcode-installer-process-fixture.exe"), fixtureBytes),
    ]);

    const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
    const defaultSource = await computeExpectedDigest([
      "main.cpp",
      "installer-process-helper.cpp",
      "CMakeLists.txt",
    ]);
    const acceptanceSource = await computeExpectedDigest([
      "main.cpp",
      "installer-process-helper.cpp",
      "CMakeLists.txt",
      "acceptance.cpp",
      "installer-process-fixture.cpp",
    ]);

    await writeFile(
      join(outputDir, "build.json"),
      JSON.stringify({
        source: defaultSource,
        binary: digest(hostBytes),
        installerProcessHelper: digest(helperBytes),
      }),
    );
    assert.equal(await isRuntimeHostReady(outputDir, "x64"), true);
    assert.equal(await isRuntimeHostReady(outputDir, "x64", { includeAcceptance: true }), false);

    await writeFile(
      join(outputDir, "build.json"),
      JSON.stringify({
        source: acceptanceSource,
        binary: digest(hostBytes),
        installerProcessHelper: digest(helperBytes),
        acceptance: digest(acceptanceBytes),
        installerProcessFixture: digest(fixtureBytes),
      }),
    );
    assert.equal(await isRuntimeHostReady(outputDir, "x64", { includeAcceptance: true }), true);

    // 若摘要未包含 acceptance 源码，即使二进制齐全也应视为未就绪以触发重编。
    await writeFile(
      join(outputDir, "build.json"),
      JSON.stringify({
        source: defaultSource,
        binary: digest(hostBytes),
        installerProcessHelper: digest(helperBytes),
        acceptance: digest(acceptanceBytes),
        installerProcessFixture: digest(fixtureBytes),
      }),
    );
    assert.equal(await isRuntimeHostReady(outputDir, "x64", { includeAcceptance: true }), false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
