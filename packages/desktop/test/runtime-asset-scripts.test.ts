import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { OFFICIAL_CONTENT_PLUGIN_ASSETS } from "../scripts/official-content-plugin-assets.mjs";
import { OFFICIAL_RUNTIME_PLUGIN_ASSETS } from "../scripts/official-runtime-plugin-assets.mjs";
import { stageOfficialContentPlugins } from "../scripts/stage-agent-bundle.mjs";
import {
  keyringPlatformPackage,
  stageCredentialKeyring,
  stageCredentialKeyringSync,
} from "../../../scripts/stage-credential-keyring.mjs";

const execFileAsync = promisify(execFile);
const desktopRoot = resolve(import.meta.dirname, "..");
const repoRoot = resolve(desktopRoot, "../..");
const prepareBundleScriptPath = resolve(desktopRoot, "scripts/prepare-agent-node-bundle.mjs");
const stageBundleScriptPath = resolve(desktopRoot, "scripts/stage-agent-bundle.mjs");
const OFFICE_VIEWER_SKILLS = [
  ["documents", "docx-viewer"],
  ["pdf", "pdf-viewer"],
  ["presentations", "pptx-viewer"],
  ["spreadsheets", "xlsx-viewer"],
] as const;
const OFFICE_INVOCATION_PATHS = [
  "scripts/tcode_libreoffice.py",
  "scripts/libreoffice-profile/user/registrymodifications.xcu",
  "scripts/libreoffice-profile/user/basic/script.xlc",
  "scripts/libreoffice-profile/user/basic/dialog.xlc",
  "scripts/libreoffice-profile/user/basic/Standard/script.xlb",
  "scripts/libreoffice-profile/user/basic/Standard/dialog.xlb",
  "scripts/libreoffice-profile/user/basic/Standard/TCode.xba",
] as const;
type OfficialAssetFixture = {
  relativePath: string;
  stagedPath: string;
  requiredSeedPaths?: readonly string[];
  requiredRuntimePaths?: readonly string[];
};

test("design-plugin 0.8.0 与 node-repl-host build-identity 清单已纳入固定资产与打包白名单", async () => {
  const designPlugin = OFFICIAL_CONTENT_PLUGIN_ASSETS.find(
    (entry) => entry.packageName === "@tcode/design-plugin",
  );
  assert.ok(designPlugin, "应注册 @tcode/design-plugin");
  assert.equal(designPlugin.stagedPath, "packages/design-plugin");
  assert.ok(designPlugin.requiredSeedPaths.includes(".tcode-plugin/plugin.json"));
  assert.ok(designPlugin.requiredSeedPaths.includes(".claude-plugin/plugin.json"));
  assert.equal(designPlugin.requiredSeedPaths.length, 23);

  const designManifest = JSON.parse(
    await readFile(
      resolve(repoRoot, designPlugin.relativePath, ".tcode-plugin/plugin.json"),
      "utf8",
    ),
  ) as { version?: string };
  assert.equal(designManifest.version, "0.8.0");

  for (const relPath of designPlugin.requiredSeedPaths) {
    assert.ok(
      existsSync(resolve(repoRoot, designPlugin.relativePath, ...relPath.split("/"))),
      `缺少 design-plugin 必需种子文件：${relPath}`,
    );
  }

  const nodeReplHost = OFFICIAL_RUNTIME_PLUGIN_ASSETS.find(
    (entry) => entry.packageName === "@tcode/node-repl-host",
  );
  assert.ok(nodeReplHost);
  assert.ok(nodeReplHost.requiredRuntimePaths.includes("dist/mcp/server.js"));
  assert.ok(nodeReplHost.requiredRuntimePaths.includes("dist/build-identity.json"));

  const prepareSource = await readFile(prepareBundleScriptPath, "utf8");
  const stageSource = await readFile(stageBundleScriptPath, "utf8");
  assert.match(prepareSource, /"\.claude-plugin"/);
  assert.match(stageSource, /"\.claude-plugin"/);
  assert.equal(/\b"test"\b/.test(stageSource), false);
});

test("Browser Use 扩展文档、Android 环境说明与四个 Office 查看器技能纳入桌面和远端固定清单", async () => {
  const browserUse = OFFICIAL_RUNTIME_PLUGIN_ASSETS.find(
    (entry) => entry.packageName === "@tcode/browser-use-plugin",
  );
  assert.ok(browserUse);
  assert.ok(browserUse.requiredRuntimePaths.includes("docs/chrome-extension.md"));
  assert.ok(
    existsSync(
      resolve(repoRoot, ...browserUse.relativePath.split("/"), "docs", "chrome-extension.md"),
    ),
  );

  const android = OFFICIAL_CONTENT_PLUGIN_ASSETS.find(
    (entry) => entry.packageName === "@tcode/android-emulator-plugin",
  );
  assert.ok(android);
  assert.ok(android.requiredSeedPaths.includes("skills/android-dev/INSTALL_ENVIRONMENT.md"));

  for (const [name, viewer] of OFFICE_VIEWER_SKILLS) {
    const entry = OFFICIAL_CONTENT_PLUGIN_ASSETS.find(
      (candidate) => candidate.packageName === `@tcode/${name}-plugin`,
    );
    assert.ok(entry);
    const format = viewer.replace(/-viewer$/u, "");
    for (const requiredPath of [
      `skills/${viewer}/SKILL.md`,
      `skills/${format}/env_setup/setup.md`,
      ...OFFICE_INVOCATION_PATHS,
    ]) {
      assert.ok(entry.requiredSeedPaths.includes(requiredPath), `${name} 缺少 ${requiredPath}`);
    }
  }
});

test("桌面与远端暂存会复制 Browser Use 扩展文档、Android 环境说明和四个 Office 查看器技能", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "tcode-official-plugin-stage-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fixtureRoot = join(directory, "repo");
  const glmDir = join(directory, "glm");

  for (const plugin of [
    ...OFFICIAL_RUNTIME_PLUGIN_ASSETS,
    ...OFFICIAL_CONTENT_PLUGIN_ASSETS,
  ] as readonly OfficialAssetFixture[]) {
    await writePluginFixtureFile(
      fixtureRoot,
      `${plugin.relativePath}/.tcode-plugin/plugin.json`,
      "{}",
    );
    for (const relativePath of [
      ...(plugin.requiredSeedPaths ?? []),
      ...(plugin.requiredRuntimePaths ?? []),
    ]) {
      await writePluginFixtureFile(
        fixtureRoot,
        `${plugin.relativePath}/${relativePath}`,
        `fixture:${plugin.stagedPath}/${relativePath}`,
      );
    }
  }

  stageOfficialContentPlugins({ glmDir, repoRoot: fixtureRoot, log: () => {} });
  const expectedCopies = [
    ["packages/browser-use-plugin", "docs/chrome-extension.md"],
    ["packages/android-emulator-plugin", "skills/android-dev/INSTALL_ENVIRONMENT.md"],
    ...OFFICE_VIEWER_SKILLS.flatMap(([name, viewer]) => {
      const stagedPath = `packages/${name}-plugin`;
      const format = viewer.replace(/-viewer$/u, "");
      return [
        [stagedPath, `skills/${viewer}/SKILL.md`] as const,
        [stagedPath, `skills/${format}/env_setup/setup.md`] as const,
        ...OFFICE_INVOCATION_PATHS.map((relativePath) => [stagedPath, relativePath] as const),
      ];
    }),
  ] as const;
  for (const [stagedPath, relativePath] of expectedCopies) {
    assert.equal(
      await readFile(resolve(glmDir, ...stagedPath.split("/"), ...relativePath.split("/")), "utf8"),
      `fixture:${stagedPath}/${relativePath}`,
    );
  }

  await rm(
    resolve(fixtureRoot, "apps/tcode-cli/packages/browser-use-plugin/docs/chrome-extension.md"),
  );
  assert.throws(
    () =>
      stageOfficialContentPlugins({
        glmDir: join(directory, "glm-missing"),
        repoRoot: fixtureRoot,
        log: () => {},
      }),
    /missing staged plugin file.*chrome-extension\.md/u,
  );
});

test("electron-builder.config.js 包含 pkijs、@napi-rs/keyring 与 tcode runtime-host", async () => {
  const configText = await readFile(resolve(desktopRoot, "electron-builder.config.js"), "utf8");
  assert.match(configText, /"pkijs"/);
  assert.match(configText, /@napi-rs\/keyring-\*\/\*\*\/\*\.node/);
  assert.match(configText, /tcode-runtime-host\.exe/);
  assert.match(configText, /tcode-installer-process-helper\.exe/);
  assert.match(configText, /writeInstallerProcessHelperDefine/);
});

test("stageCredentialKeyring 与 stageCredentialKeyringSync 仅复制目标平台二进制并排除其他变体", async (t) => {
  for (const arch of ["x64", "arm64"]) {
    assert.equal(keyringPlatformPackage(`darwin-${arch}`), `@napi-rs/keyring-darwin-${arch}`);
    assert.equal(keyringPlatformPackage(`win32-${arch}`), `@napi-rs/keyring-win32-${arch}-msvc`);
    assert.equal(keyringPlatformPackage(`linux-${arch}`), `@napi-rs/keyring-linux-${arch}-gnu`);
  }
  assert.throws(() => keyringPlatformPackage("unknown-x64"));

  for (const useSync of [false, true]) {
    const dir = await mkdtemp(join(tmpdir(), "tcode-keyring-stage-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const packageName = keyringPlatformPackage("linux-arm64");
    for (const name of ["@napi-rs/keyring", packageName, "@napi-rs/keyring-win32-x64-msvc"]) {
      const root = join(dir, "source", "node_modules", name);
      await mkdir(root, { recursive: true });
      await writeFile(
        join(root, "package.json"),
        JSON.stringify({
          name,
          main: name === packageName ? "keyring.linux-arm64-gnu.node" : "index.js",
        }),
      );
      await writeFile(join(root, "index.js"), "module.exports = {}");
      await writeFile(join(root, "LICENSE"), "fixture-license");
    }
    await writeFile(
      join(dir, "source/node_modules", packageName, "keyring.linux-arm64-gnu.node"),
      "fixture-native",
    );

    const opts = {
      sourceRoot: join(dir, "source"),
      targetRoot: join(dir, "output"),
      platformKey: "linux-arm64",
    };
    if (useSync) {
      stageCredentialKeyringSync(opts);
    } else {
      await stageCredentialKeyring(opts);
    }

    assert.equal(
      await readFile(join(dir, "output/node_modules", packageName, "LICENSE"), "utf8"),
      "fixture-license",
    );
    await assert.rejects(
      readFile(join(dir, "output/node_modules/@napi-rs/keyring-win32-x64-msvc/package.json")),
      { code: "ENOENT" },
    );
  }
});

test("bootstrap 构建官方插件运行时先清理旧 dist", async (t) => {
  const source = (await readFile(prepareBundleScriptPath, "utf8")).replace(/\r\n/g, "\n");
  const imports = source.match(/^import .+ from "node:[^"]+";$/gm)?.join("\n");
  const buildFunction = source.match(
    /function buildOfficialPluginRuntimeForBootstrap\(plugin\) \{[\s\S]*?\n\}(?=\n\nfunction)/u,
  )?.[0];
  assert.ok(imports);
  assert.ok(buildFunction);

  for (const [hasTsconfig, runtimeBuildScript] of [
    [true, "scripts/build-mcp.mjs"],
    [false, "../office-runtime/scripts/build.mjs"],
  ] as const) {
    const mockRoot = await mkdtemp(join(tmpdir(), "tcode-plugin-bootstrap-"));
    t.after(() => rm(mockRoot, { recursive: true, force: true }));
    const pluginRoot = join(mockRoot, "plugin");
    const distPath = join(pluginRoot, "dist");
    await mkdir(distPath, { recursive: true });
    await writeFile(join(distPath, "stale.js"), "old runtime");
    if (hasTsconfig) {
      await writeFile(join(pluginRoot, "tsconfig.json"), "{}");
    }

    const probe = `
${imports}
const repoRoot = ${JSON.stringify(mockRoot)};
const calls = [];
function runCommand(command, args, options) {
  if (existsSync(resolve(options.cwd, "dist"))) {
    throw new Error("旧 dist 必须在构建前清理");
  }
  calls.push({ command, args, cwd: options.cwd });
}
${buildFunction}
const plugin = {
  packageName: "@tcode/documents-plugin",
  relativePath: "plugin",
  requiredRuntimePaths: ["dist/server.mjs"],
  runtimeBuildScript: ${JSON.stringify(runtimeBuildScript)},
};
buildOfficialPluginRuntimeForBootstrap(plugin);
buildOfficialPluginRuntimeForBootstrap(plugin);
process.stdout.write(JSON.stringify(calls));
`;
    const { stdout } = await execFileAsync(process.execPath, [
      "--input-type=module",
      "--eval",
      probe,
    ]);
    const expected = [
      ...(hasTsconfig
        ? [
            {
              command: process.execPath,
              args: ["../../node_modules/typescript/bin/tsc"],
              cwd: pluginRoot,
            },
          ]
        : []),
      {
        command: process.execPath,
        args: [runtimeBuildScript],
        cwd: pluginRoot,
      },
    ];
    assert.deepEqual(JSON.parse(stdout), [...expected, ...expected]);
  }
});

test("remote CJS 构建保留原生 keyring 外部依赖且不内联平台二进制", async () => {
  const [{ build }, { REMOTE_SERVER_NATIVE_EXTERNALS }] = await Promise.all([
    import("esbuild"),
    import("../../server/buildRemoteValidation.ts"),
  ]);
  const result = await build({
    stdin: {
      contents: 'export const open = () => import("@napi-rs/keyring");',
      resolveDir: desktopRoot,
    },
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    metafile: true,
    external: REMOTE_SERVER_NATIVE_EXTERNALS,
  });
  assert.match(result.outputFiles[0]!.text, /@napi-rs\/keyring/);
  assert.equal(
    Object.keys(result.metafile!.inputs).some((name) => name.endsWith(".node")),
    false,
  );
});

test("electron-builder 配置在产物构建后清理临时生成的 NSIS 目录", async () => {
  const source = await readFile(resolve(desktopRoot, "electron-builder.config.js"), "utf8");
  assert.match(source, /afterAllArtifactBuild:\s*\(\)\s*=>\s*\{/);
  assert.match(source, /rmSync\(join\(desktopPackageRoot,\s*"build",\s*"generated"\)/);
});

async function writePluginFixtureFile(root: string, relativePath: string, content: string) {
  const filePath = resolve(root, ...relativePath.split("/"));
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}
