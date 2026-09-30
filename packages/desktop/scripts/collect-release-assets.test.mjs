import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  collectReleaseAssets,
  mergeElectronUpdateManifests,
  parseElectronUpdateManifest,
  stringifyElectronUpdateManifest,
} from "./collect-release-assets.mjs";

const collectScript = fileURLToPath(new URL("./collect-release-assets.mjs", import.meta.url));
// electron-updater 实际使用 js-yaml 解析 manifest，用它验证产物而不是自写解析器。
const { load: loadYaml } = createRequire(
  createRequire(import.meta.url).resolve("electron-updater"),
)("js-yaml");

async function createTempRoot(t) {
  const root = await mkdtemp(join(tmpdir(), "tcode-release-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function createWindowsArtifacts(t, version) {
  const root = await createTempRoot(t);
  const winX64 = join(root, "in", "tcode-win-x64");
  await mkdir(winX64, { recursive: true });
  await writeFile(join(winX64, `TCode-${version}-win-x64.exe`), "x64");
  await writeFile(
    join(winX64, "latest.yml"),
    `version: ${version}\npath: TCode-${version}-win-x64.exe\nfiles:\n  - url: TCode-${version}-win-x64.exe\n    sha512: x64\n`,
  );
  return { root, input: join(root, "in"), output: join(root, "out") };
}

test("合并同版本不同 arch 的 latest-mac.yml", () => {
  const merged = mergeElectronUpdateManifests([
    {
      version: "0.0.1",
      path: "TCode-0.0.1-mac-arm64.zip",
      sha512: "arm",
      releaseDate: "2026-01-01T00:00:00.000Z",
      files: [
        { url: "TCode-0.0.1-mac-arm64.zip", sha512: "arm", size: 10 },
        { url: "TCode-0.0.1-mac-arm64.dmg", sha512: "arm-dmg", size: 11 },
      ],
    },
    {
      version: "0.0.1",
      path: "TCode-0.0.1-mac-x64.zip",
      sha512: "x64",
      releaseDate: "2026-01-02T00:00:00.000Z",
      files: [{ url: "TCode-0.0.1-mac-x64.zip", sha512: "x64", size: 12 }],
    },
  ]);

  assert.equal(merged.version, "0.0.1");
  assert.equal(merged.path, "TCode-0.0.1-mac-arm64.zip");
  assert.equal(merged.sha512, "arm");
  assert.equal(merged.releaseDate, "2026-01-02T00:00:00.000Z");
  assert.equal(merged.files.length, 3);
});

test("版本不一致的 manifest 不能合并", () => {
  assert.throws(
    () =>
      mergeElectronUpdateManifests([
        { version: "0.0.1", files: [{ url: "a.zip" }] },
        { version: "0.0.2", files: [{ url: "b.zip" }] },
      ]),
    /cannot merge update manifests/,
  );
});

test("Linux arm64 清单单独保留，不并进 latest-linux.yml", async (t) => {
  const root = await createTempRoot(t);
  const linuxX64 = join(root, "in", "tcode-linux-x64");
  const linuxArm = join(root, "in", "tcode-linux-arm64");
  const out = join(root, "out");
  await mkdir(linuxX64, { recursive: true });
  await mkdir(linuxArm, { recursive: true });
  await writeFile(join(linuxX64, "TCode-0.0.2-linux-x86_64.AppImage"), "x64");
  await writeFile(join(linuxArm, "TCode-0.0.2-linux-arm64.AppImage"), "arm");
  await writeFile(
    join(linuxX64, "latest-linux.yml"),
    "version: 0.0.2\npath: TCode-0.0.2-linux-x86_64.AppImage\nfiles:\n  - url: TCode-0.0.2-linux-x86_64.AppImage\n    sha512: x64\n",
  );
  await writeFile(
    join(linuxArm, "latest-linux-arm64.yml"),
    "version: 0.0.2\npath: TCode-0.0.2-linux-arm64.AppImage\nfiles:\n  - url: TCode-0.0.2-linux-arm64.AppImage\n    sha512: arm\n",
  );

  const result = collectReleaseAssets(join(root, "in"), out);
  assert.equal(result.merged.includes("latest-linux.yml"), true);
  assert.equal(result.merged.includes("latest-linux-arm64.yml"), true);
  const x64 = parseElectronUpdateManifest(await readFile(join(out, "latest-linux.yml"), "utf8"));
  const arm = parseElectronUpdateManifest(
    await readFile(join(out, "latest-linux-arm64.yml"), "utf8"),
  );
  assert.equal(x64.files.length, 1);
  assert.equal(x64.files[0].url, "TCode-0.0.2-linux-x86_64.AppImage");
  assert.equal(arm.files.length, 1);
  assert.equal(arm.files[0].url, "TCode-0.0.2-linux-arm64.AppImage");
});

test("收集分目录产物并写出合并后的 latest.yml", async (t) => {
  const root = await createTempRoot(t);
  const winX64 = join(root, "in", "tcode-win-x64");
  const winArm = join(root, "in", "tcode-win-arm64");
  const out = join(root, "out");
  await mkdir(winX64, { recursive: true });
  await mkdir(winArm, { recursive: true });
  await writeFile(join(winX64, "TCode-0.0.1-win-x64.exe"), "x64");
  await writeFile(join(winArm, "TCode-0.0.1-win-arm64.exe"), "arm");
  await writeFile(
    join(winX64, "latest.yml"),
    "version: 0.0.1\npath: TCode-0.0.1-win-x64.exe\nfiles:\n  - url: TCode-0.0.1-win-x64.exe\n    sha512: x64\n",
  );
  await writeFile(
    join(winArm, "latest.yml"),
    "version: 0.0.1\npath: TCode-0.0.1-win-arm64.exe\nfiles:\n  - url: TCode-0.0.1-win-arm64.exe\n    sha512: arm\n",
  );

  const result = collectReleaseAssets(join(root, "in"), out);
  assert.deepEqual(result.merged, ["latest.yml", "preview.yml"]);
  const merged = parseElectronUpdateManifest(await readFile(join(out, "latest.yml"), "utf8"));
  assert.equal(merged.files.length, 2);
  assert.equal(await readFile(join(out, "TCode-0.0.1-win-x64.exe"), "utf8"), "x64");
  assert.equal(await readFile(join(out, "TCode-0.0.1-win-arm64.exe"), "utf8"), "arm");
});

test("正式版同时写 stable 与 preview 通道，两份内容一致", async (t) => {
  const { input, output } = await createWindowsArtifacts(t, "0.0.3");

  const result = collectReleaseAssets(input, output);

  assert.deepEqual(result.merged, ["latest.yml", "preview.yml"]);
  assert.equal(
    await readFile(join(output, "latest.yml"), "utf8"),
    await readFile(join(output, "preview.yml"), "utf8"),
  );
});

test("预览版只写 preview 通道，不覆盖 stable manifest", async (t) => {
  const { input, output } = await createWindowsArtifacts(t, "0.0.4-preview.1");

  const result = collectReleaseAssets(input, output);

  assert.deepEqual(result.merged, ["preview.yml"]);
  const files = await readdir(output);
  assert.equal(files.includes("latest.yml"), false);
  assert.equal(files.includes("preview.yml"), true);
});

test("多行 Markdown 更新说明写入 manifest 后可被 js-yaml 原样解析", async (t) => {
  const { input, output } = await createWindowsArtifacts(t, "0.0.5");
  const notes =
    '## 新功能\n\n- 支持 "引号" 与 : 冒号\n- 第二条 # 不是注释\n\n## 问题修复\n\n  缩进行';

  collectReleaseAssets(input, output, { releaseNotes: notes });

  const manifest = loadYaml(await readFile(join(output, "latest.yml"), "utf8"));
  assert.equal(manifest.releaseNotes, notes);
  assert.equal(manifest.version, "0.0.5");
  assert.equal(manifest.files[0].url, "TCode-0.0.5-win-x64.exe");
});

test("没有更新说明时 manifest 不带 releaseNotes 字段", async (t) => {
  const { input, output } = await createWindowsArtifacts(t, "0.0.6");

  collectReleaseAssets(input, output);

  assert.equal(
    "releaseNotes" in loadYaml(await readFile(join(output, "latest.yml"), "utf8")),
    false,
  );
});

test("解析与回写保留 AppImage 差分下载所需的 blockMapSize", () => {
  const manifest = parseElectronUpdateManifest(
    "version: 0.0.1\nfiles:\n  - url: TCode-0.0.1-linux-x86_64.AppImage\n    sha512: abc\n    size: 100\n    blockMapSize: 7\npath: TCode-0.0.1-linux-x86_64.AppImage\nsha512: abc\n",
  );

  assert.equal(manifest.files[0].blockMapSize, 7);
  assert.equal(loadYaml(stringifyElectronUpdateManifest(manifest)).files[0].blockMapSize, 7);
});

test("没有任何 manifest 时拒绝发布", async (t) => {
  const root = await createTempRoot(t);
  await mkdir(join(root, "in"), { recursive: true });

  assert.throws(
    () => collectReleaseAssets(join(root, "in"), join(root, "out")),
    /no update manifests found/,
  );
});

test("manifest 引用的安装包缺失时拒绝发布，且不创建发布目录", async (t) => {
  const { root, input, output } = await createWindowsArtifacts(t, "0.0.9");
  await rm(join(input, "tcode-win-x64", "TCode-0.0.9-win-x64.exe"));

  assert.throws(
    () => collectReleaseAssets(input, output),
    /references missing file TCode-0\.0\.9-win-x64\.exe/,
  );
  assert.deepEqual(await readdir(root), ["in"]);
});

test("同一批产物混入多个版本时拒绝发布", async (t) => {
  const { root, input, output } = await createWindowsArtifacts(t, "0.0.9");
  const macDir = join(root, "in", "tcode-mac-arm64");
  await mkdir(macDir, { recursive: true });
  await writeFile(join(macDir, "TCode-0.0.8-mac-arm64.zip"), "mac");
  await writeFile(
    join(macDir, "latest-mac.yml"),
    "version: 0.0.8\npath: TCode-0.0.8-mac-arm64.zip\nfiles:\n  - url: TCode-0.0.8-mac-arm64.zip\n    sha512: mac\n",
  );

  assert.throws(
    () => collectReleaseAssets(input, output),
    /multiple versions: 0\.0\.9, 0\.0\.8|multiple versions: 0\.0\.8, 0\.0\.9/,
  );
});

test("只发布 manifest 引用的安装包及其 blockmap，忽略 win-unpacked 等中间产物", async (t) => {
  const { input, output } = await createWindowsArtifacts(t, "0.0.10");
  const dist = join(input, "tcode-win-x64");
  await writeFile(join(dist, "TCode-0.0.10-win-x64.exe.blockmap"), "blockmap");
  await writeFile(join(dist, "builder-debug.yml"), "debug");
  await mkdir(join(dist, "win-unpacked", "resources"), { recursive: true });
  await writeFile(join(dist, "win-unpacked", "TCode.exe"), "unpacked");
  await writeFile(join(dist, "win-unpacked", "resources", "helper.zip"), "unpacked");

  const result = collectReleaseAssets(input, output);

  assert.deepEqual(result.copied.toSorted(), [
    "TCode-0.0.10-win-x64.exe",
    "TCode-0.0.10-win-x64.exe.blockmap",
  ]);
  assert.deepEqual((await readdir(output)).toSorted(), [
    "TCode-0.0.10-win-x64.exe",
    "TCode-0.0.10-win-x64.exe.blockmap",
    "latest.yml",
    "preview.yml",
  ]);
});

test("命令行：正式版写两个通道并带上更新说明", async (t) => {
  const { root, input, output } = await createWindowsArtifacts(t, "0.0.7");
  const notesFile = join(root, "notes.md");
  await writeFile(notesFile, "## 新功能\r\n\r\n- 第一条\r\n");

  execFileSync(process.execPath, [collectScript, input, output, "--notes-file", notesFile], {
    stdio: "pipe",
  });

  assert.equal(
    loadYaml(await readFile(join(output, "latest.yml"), "utf8")).releaseNotes,
    "## 新功能\n\n- 第一条",
  );
  assert.equal(loadYaml(await readFile(join(output, "preview.yml"), "utf8")).version, "0.0.7");
});

test("命令行：预览版只写 preview 通道，缺少说明文件时降级为空说明", async (t) => {
  const { root, input, output } = await createWindowsArtifacts(t, "0.0.8-preview.1");

  const run = spawnSync(
    process.execPath,
    [collectScript, input, output, "--notes-file", join(root, "missing.md")],
    { encoding: "utf8" },
  );

  assert.equal(run.status, 0);
  assert.match(run.stdout, /merged=preview\.yml/);
  assert.match(run.stderr, /未找到更新说明/);
  assert.equal((await readdir(output)).includes("latest.yml"), false);
});

test("命令行：缺少参数时给出用法并以非零状态退出", () => {
  const run = spawnSync(process.execPath, [collectScript], { encoding: "utf8" });

  assert.equal(run.status, 1);
  assert.match(run.stderr, /usage: collect-release-assets\.mjs/);
});
