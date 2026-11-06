import { createHash, randomUUID } from "node:crypto";
import { cp, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveOfflinePluginArchives } from "../source-assets.mjs";
import { extractFixedArchive, zipDirectory } from "./archive.mjs";
import { adaptCraftInitialization, CRAFT_INITIALIZATION_NAMES } from "./craft-initialization.mjs";

/** UI 列表对应指定上游 README 的 UI 章节；不顺带发布其它联网插件。 */
const UI_NAMES = new Set([
  "excalidraw",
  "photocraft",
  "vectorcraft",
  "pdfcraft",
  "designcraft",
  "wordcraft",
  "gridcraft",
  "deckcraft",
  "cadcraft",
  "soundcraft",
  "zcode-mcp-app-dev",
]);
const sourceRoot = dirname(fileURLToPath(import.meta.url));

/** 修改后的制品独立版本化，避免替换上游同版本归档，且能够从已安装的上游版本升级。 */
function adaptedVersion(version, name) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`无法为上游版本生成独立适配版：${version}`);
  // 既有客户端会coerce掉预发布段，必须提升patch版本才能被其更新比较器识别。
  const increment = CRAFT_INITIALIZATION_NAMES.includes(name) ? 2 : 1;
  return `${match[1]}.${match[2]}.${Number(match[3]) + increment}-tcode.1`;
}

/**
 * 保留编译后的服务、编辑器、字体、WASM 和许可证，仅适配客户端已支持的清单路径。
 * 显式提供 ZCode 数据目录，防止旧客户端上的原版服务回退写入用户 .zcode 目录。
 */
export async function packageOfflineUiPlugins({
  output = ".agent-runtime/approval-plugins/build/latest",
  pluginNames,
} = {}) {
  const out = resolve(output);
  const selected = pluginNames ? new Set(pluginNames) : UI_NAMES;
  if (!selected.size || [...selected].some((name) => !UI_NAMES.has(name)))
    throw new Error("UI插件选择包含未支持的名称。");
  const archives = await resolveOfflinePluginArchives();
  const records = [];
  for (const archive of archives.filter((a) => selected.has(a.name))) {
    const root = await extractFixedArchive(archive.path, join(out, "work", archive.name), {
      prefix: archive.name,
    });
    const original = JSON.parse(await readFile(join(root, ".zcode-plugin/plugin.json"), "utf8"));
    if (original.name !== archive.name || original.version !== archive.version)
      throw new Error(`插件来源清单不符：${archive.name}`);
    const manifest = JSON.parse(
      JSON.stringify(original)
        .replaceAll("${ZCODE_PLUGIN_ROOT}", "${TCODE_PLUGIN_ROOT}")
        .replaceAll("${ZCODE_PLUGIN_DATA}", "${TCODE_PLUGIN_DATA}")
        .replaceAll("${ZCODE_PROJECT_DIR}", "${TCODE_PROJECT_DIR}"),
    );
    manifest.version = adaptedVersion(original.version, archive.name);
    manifest.category = archive.name === "zcode-mcp-app-dev" ? "developer-tools" : "productivity";
    for (const server of Object.values(manifest.mcpServers ?? {})) {
      if (typeof server !== "object" || !server || server.type !== "stdio")
        throw new Error(`UI 插件必须是已编译的本地服务：${archive.name}`);
      server.env = {
        ...server.env,
        ZCODE_PLUGIN_ROOT: "${TCODE_PLUGIN_ROOT}",
        ZCODE_PLUGIN_DATA: "${TCODE_PLUGIN_DATA}",
        ZCODE_PROJECT_DIR: "${TCODE_PROJECT_DIR}",
      };
      server.args = ["${TCODE_PLUGIN_ROOT}/scripts/offline-entry.mjs", ...(server.args ?? [])];
    }
    if (Object.keys(manifest.mcpServers ?? {}).length) {
      await mkdir(join(root, "scripts"), { recursive: true });
      await cp(join(sourceRoot, "ui-network-guard.mjs"), join(root, "scripts/offline-network.mjs"));
      await cp(join(sourceRoot, "ui-entry.mjs"), join(root, "scripts/offline-entry.mjs"));
    }
    if (archive.name === "zcode-mcp-app-dev") {
      const sdk = archives.find((entry) => entry.name === "mcp-app-dev-deps");
      if (!sdk) throw new Error("开发技能缺少固定离线 SDK");
      await extractFixedArchive(sdk.path, join(root, "developer-kit"));
      await cp(
        join(sourceRoot, "mcp-app-dev/init-app.mjs"),
        join(root, "developer-kit/init-app.mjs"),
      );
      await cp(join(sourceRoot, "mcp-app-dev/template"), join(root, "developer-kit/template"), {
        recursive: true,
      });
      await cp(
        join(sourceRoot, "mcp-app-dev/SKILL.md"),
        join(root, "skills/developing-mcp-apps/SKILL.md"),
      );
      manifest.description = "使用随包官方 SDK 与构建工具，离线开发 TCode MCP 页面插件。";
      manifest.description_i18n = {
        "zh-CN": manifest.description,
        en: "Develop TCode MCP Apps offline with bundled official SDKs and build tools.",
      };
    }
    await mkdir(join(root, ".tcode-plugin"), { recursive: true });
    await writeFile(
      join(root, ".tcode-plugin/plugin.json"),
      JSON.stringify(manifest, null, 2) + "\n",
    );
    await mkdir(join(root, "source"), { recursive: true });
    const provenance = {
      schemaVersion: 1,
      source: "ZCode",
      originalVersion: original.version,
      archiveSha256: archive.sha256,
      archiveUrl: archive.source,
      version: manifest.version,
      adaptations: [
        "清单路径使用现有 TCODE 变量",
        "插件数据目录由宿主显式传入",
        "保留原编辑器引擎、WASM 与许可证字节；页面适配单独记录",
      ],
    };
    if (archive.name === "zcode-mcp-app-dev")
      provenance.adaptations.push("附带固定 SDK、本地构建器和离线开发模板");
    if (CRAFT_INITIALIZATION_NAMES.includes(archive.name)) {
      const panelPath = join(root, "dist/panel.html");
      const adapted = adaptCraftInitialization(archive.name, await readFile(panelPath, "utf8"));
      await writeFile(panelPath, adapted.html);
      provenance.panelInitialization = adapted.provenance;
      provenance.adaptations.push(adapted.provenance.reason);
    }
    await writeFile(
      join(root, "source/tcode-offline.json"),
      JSON.stringify(provenance, null, 2) + "\n",
    );
    const target = join(out, "packages", `${archive.name}.zip`);
    const staged = join(out, "work", `${archive.name}-${randomUUID()}.zip`);
    let bytes;
    try {
      await zipDirectory(root, staged);
      bytes = await readFile(staged);
      await mkdir(dirname(target), { recursive: true });
      try {
        // 已存在的分发可能仍是升级/回退基线；只允许同字节重建，不覆盖不同内容。
        await writeFile(target, bytes, { flag: "wx" });
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        if (!(await readFile(target)).equals(bytes))
          throw new Error(`插件归档已存在且内容不同，请使用独立输出目录：${target}`);
      }
    } finally {
      await unlink(staged).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    records.push({
      name: archive.name,
      version: manifest.version,
      path: target,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      source: provenance,
    });
  }
  if (records.length !== selected.size) throw new Error("UI 固定资源缺少指定插件");
  await writeFile(join(out, "ui-plugins.json"), JSON.stringify(records, null, 2) + "\n");
  return records;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await packageOfflineUiPlugins({
    output: process.argv[2],
    ...(process.argv.length > 3 ? { pluginNames: process.argv.slice(3) } : {}),
  });
  console.log(
    JSON.stringify(
      result.map(({ name, version, bytes, sha256 }) => ({ name, version, bytes, sha256 })),
      null,
      2,
    ),
  );
}
