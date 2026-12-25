import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  agentBundleExtraResources,
  verifyStagedCredentialKeyring,
} from "./agent-bundle-resources.mjs";
import { stageKoffiIntoBundledAgents, verifyStagedKoffi } from "./koffi-package-assets.mjs";
import {
  keyringPlatformPackage,
  stageCredentialKeyringSync,
} from "../../../scripts/stage-credential-keyring.mjs";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

test("内置工作流技能随 Agent 复制到最终资源，缺件或空文件都不能发包", async (t) => {
  const { stageBundledSkills, verifyBundledSkills } = await import("./stage-agent-bundle.mjs");
  const platformKey = "win32-x64";
  const { desktopRoot, resourcesDir } = await stageAgentTree(t, platformKey, {
    includeNodeModules: false,
  });
  const glmDir = join(desktopRoot, "bundled-agents", platformKey, "glm");
  await stageBundledSkills({ glmDir, repoRoot });
  await copyExtraResources({
    desktopRoot,
    resourcesDir,
    entries: agentBundleExtraResources(platformKey, { desktopRoot }),
  });
  const installed = join(resourcesDir, "glm");
  const skills = join("packages", "bundled-skills", "skills", "dynamic-workflows");
  await verifyBundledSkills(installed);
  for (const name of ["SKILL.md", "patterns.md", "examples.md"]) {
    assert.deepEqual(
      await readFile(join(installed, skills, name)),
      await readFile(join(repoRoot, "apps", "tcode-cli", skills, name)),
    );
  }
  const file = join(installed, skills, "SKILL.md");
  await rename(file, file + ".old");
  await assert.rejects(verifyBundledSkills(installed), { code: "ENOENT", path: file });
  await writeFile(file, "");
  await assert.rejects(verifyBundledSkills(installed), /内置技能文件无效.*SKILL\.md/u);
});

// adapters 包声明了 koffi 依赖，暂存时从它出发解析已安装的 koffi。
const koffiPackageRoot = resolve(repoRoot, "apps/tcode-cli/packages/adapters");

// 从 electron-builder 自身解析 app-builder-lib，与打包时实际使用的复制实现保持一致。
const electronBuilderRequire = createRequire(
  createRequire(import.meta.url).resolve("electron-builder"),
);
const { FileMatcher, copyFiles } = electronBuilderRequire("app-builder-lib/out/fileMatcher.js");

async function stageFakeKeyringSource(root, platformKey) {
  const sourceRoot = join(root, "keyring-source");
  const nativePackage = keyringPlatformPackage(platformKey);
  const nativeBinaryName = `keyring.${platformKey}.node`;

  for (const name of ["@napi-rs/keyring", nativePackage]) {
    const pkgDir = join(sourceRoot, "node_modules", name);
    await mkdir(pkgDir, { recursive: true });
    await writeFile(
      join(pkgDir, "package.json"),
      JSON.stringify({
        name,
        main: name === nativePackage ? nativeBinaryName : "index.js",
      }),
    );
    if (name === nativePackage) {
      await writeFile(join(pkgDir, nativeBinaryName), `fake-native-${platformKey}`);
    } else {
      await writeFile(join(pkgDir, "index.js"), "module.exports = {};");
    }
    await writeFile(join(pkgDir, "LICENSE"), "MIT");
  }
  return sourceRoot;
}

async function stageAgentTree(t, platformKey, options = {}) {
  const { targetPlatform, includeNodeModules = true } = options;
  const root = await mkdtemp(join(tmpdir(), "tcode-agent-resources-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const desktopRoot = join(root, "desktop");
  const stagedGlmDir = join(desktopRoot, "bundled-agents", platformKey, "glm");
  await mkdir(join(stagedGlmDir, "packages"), { recursive: true });
  await writeFile(join(stagedGlmDir, "tcode.cjs"), "// agent bundle");
  await writeFile(join(stagedGlmDir, "tcode.cjs.map"), "{}");
  if (includeNodeModules) {
    if (targetPlatform) {
      stageKoffiIntoBundledAgents({ koffiPackageRoot, glmDir: stagedGlmDir, targetPlatform });
    }
    const keyringSourceRoot = await stageFakeKeyringSource(root, platformKey);
    stageCredentialKeyringSync({
      sourceRoot: keyringSourceRoot,
      targetRoot: stagedGlmDir,
      platformKey,
    });
  }
  return { desktopRoot, resourcesDir: join(root, "resources") };
}

// 与 electron-builder 的 getFileMatchers 一致：from 相对包根解析，to 相对 resources 目录解析。
async function copyExtraResources({ desktopRoot, resourcesDir, entries }) {
  const matchers = entries.map(
    (entry) =>
      new FileMatcher(
        resolve(desktopRoot, entry.from),
        resolve(resourcesDir, entry.to),
        (value) => value,
        entry.filter,
      ),
  );
  await copyFiles(matchers);
}

test("Windows 目标的 Agent 条目复制后，安装包目录带有 koffi 与 @napi-rs/keyring", async (t) => {
  const targetPlatform = { os: "win32", arch: "x64" };
  const { desktopRoot, resourcesDir } = await stageAgentTree(t, "win32-x64", { targetPlatform });

  await copyExtraResources({
    desktopRoot,
    resourcesDir,
    entries: agentBundleExtraResources("win32-x64", { desktopRoot }),
  });

  assert.deepEqual(verifyStagedKoffi({ resourcesDir, targetPlatform }), []);
  assert.deepEqual(verifyStagedCredentialKeyring({ resourcesDir, platformKey: "win32-x64" }), []);
  assert.ok(existsSync(join(resourcesDir, "glm", "tcode.cjs")), "Agent 入口应被复制");
  assert.ok(!existsSync(join(resourcesDir, "glm", "tcode.cjs.map")), "sourcemap 不应随包");
});

test("只复制整个 glm 目录会丢掉根下的 node_modules（electron-builder 的内置过滤）", async (t) => {
  const targetPlatform = { os: "win32", arch: "x64" };
  const { desktopRoot, resourcesDir } = await stageAgentTree(t, "win32-x64", { targetPlatform });
  const [glmEntry] = agentBundleExtraResources("win32-x64", { desktopRoot });

  await copyExtraResources({ desktopRoot, resourcesDir, entries: [glmEntry] });

  assert.equal(verifyStagedKoffi({ resourcesDir, targetPlatform }).length, 1);
  assert.ok(verifyStagedCredentialKeyring({ resourcesDir, platformKey: "win32-x64" }).length > 0);
});

test("macOS、Linux 与 Windows 三端在存在 glm/node_modules 时统一复制 @napi-rs/keyring 原生运行库", async (t) => {
  for (const [platformKey, targetPlatform] of [
    ["darwin-arm64", undefined],
    ["linux-x64", undefined],
    ["win32-x64", { os: "win32", arch: "x64" }],
  ]) {
    const { desktopRoot, resourcesDir } = await stageAgentTree(t, platformKey, { targetPlatform });
    const entries = agentBundleExtraResources(platformKey, { desktopRoot });
    assert.deepEqual(
      entries.map((entry) => entry.to),
      ["glm", "glm/node_modules"],
      `${platformKey} 应包含 glm/node_modules 条目`,
    );

    await copyExtraResources({ desktopRoot, resourcesDir, entries });

    assert.deepEqual(
      verifyStagedCredentialKeyring({ resourcesDir, platformKey }),
      [],
      `${platformKey} 复制产物应包含 @napi-rs/keyring 及目标原生包`,
    );
    if (targetPlatform) {
      assert.deepEqual(verifyStagedKoffi({ resourcesDir, targetPlatform }), []);
    }
  }
});

test("未生成 glm/node_modules 时只返回 glm 条目，且校验器能检出缺失", async (t) => {
  const { desktopRoot, resourcesDir } = await stageAgentTree(t, "darwin-arm64", {
    includeNodeModules: false,
  });
  const entries = agentBundleExtraResources("darwin-arm64", { desktopRoot });
  assert.deepEqual(
    entries.map((entry) => entry.to),
    ["glm"],
  );
  await copyExtraResources({ desktopRoot, resourcesDir, entries });
  assert.ok(
    verifyStagedCredentialKeyring({ resourcesDir, platformKey: "darwin-arm64" }).length > 0,
  );
});
