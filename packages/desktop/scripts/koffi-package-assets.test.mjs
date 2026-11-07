import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  resolveKoffiTargetPlatform,
  stageKoffiIntoBundledAgents,
  verifyStagedKoffi,
} from "./koffi-package-assets.mjs";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
// adapters 包声明了 koffi 依赖，暂存时从它出发解析已安装的 koffi。
const koffiPackageRoot = resolve(repoRoot, "apps/tcode-cli/packages/adapters");

async function createResourcesDir(t) {
  const root = await mkdtemp(join(tmpdir(), "tcode-koffi-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const resourcesDir = join(root, "resources");
  const glmDir = join(resourcesDir, "glm");
  await mkdir(glmDir, { recursive: true });
  return { resourcesDir, glmDir };
}

test("只有 Windows 平台键需要暂存 koffi", () => {
  assert.deepEqual(resolveKoffiTargetPlatform("win32-x64"), { os: "win32", arch: "x64" });
  assert.deepEqual(resolveKoffiTargetPlatform("win32-arm64"), { os: "win32", arch: "arm64" });
  assert.equal(resolveKoffiTargetPlatform("darwin-arm64"), undefined);
  assert.equal(resolveKoffiTargetPlatform("linux-x64"), undefined);
});

test("暂存 koffi 只带入口、许可证和目标平台原生文件", async (t) => {
  const { glmDir } = await createResourcesDir(t);

  const nativePath = stageKoffiIntoBundledAgents({
    koffiPackageRoot,
    glmDir,
    targetPlatform: { os: "win32", arch: "x64" },
  });

  const koffiRoot = join(glmDir, "node_modules", "koffi");
  assert.equal(nativePath, join(koffiRoot, "build", "koffi", "win32_x64", "koffi.node"));
  for (const file of ["index.js", "package.json", "index.d.ts", "LICENSE.txt"]) {
    assert.ok(existsSync(join(koffiRoot, file)), `缺少 ${file}`);
  }
  assert.deepEqual(await readdir(join(koffiRoot, "build", "koffi")), ["win32_x64"]);
});

test("缺目标平台原生文件时暂存直接失败，不静默跳过", async (t) => {
  const { glmDir } = await createResourcesDir(t);

  assert.throws(
    () =>
      stageKoffiIntoBundledAgents({
        koffiPackageRoot,
        glmDir,
        targetPlatform: { os: "win32", arch: "mips" },
      }),
    /missing target native addon.*win32_mips/s,
  );
});

test("校验读取 Agent 目录下的 koffi，缺件时给出具体路径", async (t) => {
  const { resourcesDir, glmDir } = await createResourcesDir(t);
  const targetPlatform = { os: "win32", arch: "x64" };

  const missing = verifyStagedKoffi({ resourcesDir, targetPlatform });
  assert.equal(missing.length, 1);
  assert.match(missing[0], /win32_x64/);
  assert.match(missing[0], /glm[\\/]node_modules[\\/]koffi/);

  stageKoffiIntoBundledAgents({ koffiPackageRoot, glmDir, targetPlatform });
  assert.deepEqual(verifyStagedKoffi({ resourcesDir, targetPlatform }), []);
});

test(
  "暂存出的 koffi 能在 Agent 目录旁真实加载 kernel32",
  { skip: process.platform !== "win32" || process.arch !== "x64" },
  async (t) => {
    const { glmDir } = await createResourcesDir(t);
    stageKoffiIntoBundledAgents({
      koffiPackageRoot,
      glmDir,
      targetPlatform: { os: "win32", arch: "x64" },
    });

    // 与安装包一致：探针脚本位于 glm 目录，koffi 由其旁边的 node_modules 解析。
    // 放进子进程加载：Windows 不能删除仍被进程加载的 koffi.node，测试清理会因此失败。
    await writeFile(
      join(glmDir, "probe.cjs"),
      [
        'const koffi = require("koffi");',
        'const kernel32 = koffi.load("kernel32.dll");',
        'const getCurrentProcessId = kernel32.func("__stdcall", "GetCurrentProcessId", "uint32", []);',
        "process.stdout.write(String(getCurrentProcessId() === process.pid));",
      ].join("\n"),
    );

    const output = execFileSync(process.execPath, [join(glmDir, "probe.cjs")], {
      cwd: glmDir,
      encoding: "utf8",
    });

    assert.equal(output, "true");
  },
);
