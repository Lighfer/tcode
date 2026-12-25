import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isSeedCurrent, isSeedUsable, SEED_MARKER_FILE } from "./official-plugin-cache-state.js";
import { OFFICIAL_PLUGIN_DEFINITIONS } from "./official-plugin-definitions.js";
import { officialPluginCacheRoot } from "./official-plugin-seed-source.js";

const PACKAGES_DIR = fileURLToPath(new URL("../../../", import.meta.url));

const BUMPED_OFFICIAL_PLUGINS = [
  {
    directory: "ios-simulator-plugin",
    name: "ios-simulator",
    packageName: "@tcode/ios-simulator-plugin",
    previousVersion: "0.1.0",
    version: "0.1.1",
  },
  {
    directory: "tcode-guide-plugin",
    name: "tcode-guide",
    packageName: "@tcode/tcode-guide-plugin",
    previousVersion: "0.3.0",
    version: "0.3.1",
  },
] as const;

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

test("同版本本地修复的插件清单、包版本与 bootstrap 定义一致", async () => {
  for (const plugin of BUMPED_OFFICIAL_PLUGINS) {
    const manifest = JSON.parse(
      await readFile(join(PACKAGES_DIR, plugin.directory, ".tcode-plugin", "plugin.json"), "utf8"),
    ) as { name?: string; version?: string };
    const packageJson = JSON.parse(
      await readFile(join(PACKAGES_DIR, plugin.directory, "package.json"), "utf8"),
    ) as { name?: string; version?: string };
    const definition = OFFICIAL_PLUGIN_DEFINITIONS.find((entry) => entry.name === plugin.name);

    assert.equal(manifest.name, plugin.name);
    assert.equal(manifest.version, plugin.version);
    assert.equal(packageJson.name, plugin.packageName);
    assert.equal(packageJson.version, plugin.version);
    assert.equal(definition?.version, plugin.version);
  }

  const iosMcpSource = await readFile(
    join(PACKAGES_DIR, "ios-simulator-plugin", "src", "mcp", "server.ts"),
    "utf8",
  );
  assert.match(iosMcpSource, /name:\s*"ios-simulator",\s*version:\s*"0\.1\.1"/u);
});

test("补丁升版沿既有版本目录切换种子，旧缓存只保留可用性回退", async () => {
  for (const plugin of BUMPED_OFFICIAL_PLUGINS) {
    const definition = OFFICIAL_PLUGIN_DEFINITIONS.find((entry) => entry.name === plugin.name);
    assert.ok(definition, `缺少 ${plugin.name} 定义`);
    const previousDefinition = { ...definition, version: plugin.previousVersion };
    const directory = await mkdtemp(join(tmpdir(), `tcode-${plugin.name}-seed-`));
    const storageRoot = join(directory, "storage");

    try {
      const previousRoot = officialPluginCacheRoot(storageRoot, previousDefinition);
      const currentRoot = officialPluginCacheRoot(storageRoot, definition);
      assert.notEqual(previousRoot, currentRoot);
      assert.ok(previousRoot.endsWith(join(plugin.name, plugin.previousVersion)));
      assert.ok(currentRoot.endsWith(join(plugin.name, plugin.version)));

      await writeSeedFixture(previousRoot, definition.name, plugin.previousVersion, definition);
      assert.equal(await isSeedUsable(previousRoot, definition), true);
      assert.equal(await isSeedCurrent(previousRoot, { definition, files: [] }), false);

      await writeSeedFixture(currentRoot, definition.name, plugin.version, definition);
      assert.equal(await isSeedCurrent(currentRoot, { definition, files: [] }), true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test("Browser Use 扩展文档、Android 环境说明与四个 Office 查看器技能均列为必选种子", async () => {
  const browserUse = OFFICIAL_PLUGIN_DEFINITIONS.find((entry) => entry.name === "browser-use");
  assert.ok(browserUse?.requiredSeedPaths?.includes("docs/chrome-extension.md"));
  await readFile(join(PACKAGES_DIR, "browser-use-plugin", "docs", "chrome-extension.md"), "utf8");

  const android = OFFICIAL_PLUGIN_DEFINITIONS.find((entry) => entry.name === "android-emulator");
  assert.ok(android?.requiredSeedPaths?.includes("skills/android-dev/INSTALL_ENVIRONMENT.md"));
  await readFile(
    join(
      PACKAGES_DIR,
      "android-emulator-plugin",
      "skills",
      "android-dev",
      "INSTALL_ENVIRONMENT.md",
    ),
    "utf8",
  );

  for (const [name, viewer] of OFFICE_VIEWER_SKILLS) {
    const definition = OFFICIAL_PLUGIN_DEFINITIONS.find((entry) => entry.name === name);
    const format = viewer.replace(/-viewer$/u, "");
    const requiredPaths = [
      `skills/${viewer}/SKILL.md`,
      `skills/${format}/env_setup/setup.md`,
      ...OFFICE_INVOCATION_PATHS,
    ];
    for (const requiredPath of requiredPaths) {
      assert.ok(
        definition?.requiredSeedPaths?.includes(requiredPath),
        `${name} 缺少必选资源 ${requiredPath}`,
      );
      await readFile(join(PACKAGES_DIR, `${name}-plugin`, ...requiredPath.split("/")), "utf8");
    }
  }
});

async function writeSeedFixture(
  root: string,
  pluginName: string,
  pluginVersion: string,
  definition: (typeof OFFICIAL_PLUGIN_DEFINITIONS)[number],
) {
  for (const relativePath of definition.requiredSeedPaths ?? []) {
    await writeFixtureFile(root, relativePath, `fixture:${relativePath}`);
  }
  await writeFixtureFile(root, ".tcode-plugin/plugin.json", JSON.stringify({ name: pluginName }));
  await writeFixtureFile(root, SEED_MARKER_FILE, JSON.stringify({ pluginVersion, version: 1 }));
}

async function writeFixtureFile(root: string, relativePath: string, content: string) {
  const filePath = join(root, ...relativePath.split("/"));
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}
