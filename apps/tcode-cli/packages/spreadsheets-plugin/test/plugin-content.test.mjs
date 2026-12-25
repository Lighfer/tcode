import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PLUGIN_DIR = fileURLToPath(new URL("../", import.meta.url));
const XLSX_SKILL_DIR = join(PLUGIN_DIR, "skills", "xlsx");
const EXPECTED_SOURCE_COMMIT = "82a618d43999f50b22115cfba5d602ec2c6b9e8b";
const VIEWER_TOOLS = [
  "open_document",
  "read_document",
  "search_document",
  "show_in_viewer",
  "get_view",
  "capture_view",
];
const ONLINE_INSTALL =
  /\b(?:brew|apt|apt-get|dnf|winget|choco|scoop|conda|pacman)\s+(?:install|-[a-z]+|-S)\b|\bpip\s+install\b|\bnpm\s+install\b|\bpnpm\s+add\b|curl\s+-[a-zA-Z]*\s*https?:\/\//iu;

function read(relativePath) {
  return readFile(join(PLUGIN_DIR, relativePath), "utf8");
}

function listFiles(directory, predicate) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFiles(fullPath, predicate));
    } else if (predicate(fullPath)) {
      files.push(fullPath);
    }
  }
  return files;
}

test("xlsx-viewer 技能描述真实查看工具、锚点与计算值语义", async () => {
  const content = await read("skills/xlsx-viewer/SKILL.md");
  assert.match(content, /^---\nname: xlsx-viewer\ndescription: .+\n---\n/u);
  for (const tool of VIEWER_TOOLS) {
    assert.ok(content.includes(`\`${tool}(`), `缺少查看工具说明：${tool}`);
  }
  assert.match(content, /`Sheet!A1`.*`Sheet!A1:D20`/u);
  assert.match(content, /not calculated in file/u);
  assert.match(content, /viewer is read-only/u);
  assert.match(content, /TCode Desktop local workspaces/u);
  assert.doesNotMatch(content, /ZCode/u);
});

test("xlsx 技能文档接入统一启动器且不包含在线安装命令", async () => {
  for (const file of listFiles(XLSX_SKILL_DIR, (path) => path.endsWith(".md"))) {
    const content = readFileSync(file, "utf8");
    assert.doesNotMatch(content, ONLINE_INSTALL, `${file} 仍包含在线安装命令`);
  }
  const skill = await read("skills/xlsx/SKILL.md");
  const pipeline = await read("skills/xlsx/quality/pipeline.md");
  assert.match(skill, /scripts\/tcode_libreoffice\.py/u);
  assert.match(skill, /recalc --timeout 120/u);
  assert.match(pipeline, /scripts\/tcode_libreoffice\.py/u);
  assert.doesNotMatch(skill, /downloaded fonts only as fallbacks/u);
});

test("xlsx.py 导入统一启动器并移除旧 soffice 直调", async () => {
  const script = await read("skills/xlsx/xlsx.py");
  const launcher = await read("scripts/tcode_libreoffice.py");
  assert.match(launcher, /RECALC_MACRO/u);
  assert.match(script, /from tcode_libreoffice import/u);
  assert.match(script, /run_libreoffice\(\[\], recalculate=/u);
  assert.doesNotMatch(script, /def _find_soffice/u);
  assert.doesNotMatch(script, /--convert-to", "xlsx:Calc MS Excel 2007 XML/u);
});

test("来源记录版本与本地文件摘要真实对应", async () => {
  const pkg = JSON.parse(await read("package.json"));
  const source = JSON.parse(await read("references/upstream-source.json"));
  assert.equal(source.sourceCommit, EXPECTED_SOURCE_COMMIT);
  assert.equal(source.version, pkg.version);
  assert.doesNotMatch(source.productionSkills, /固定a9/u);
  assert.equal(new Set(source.files.map((entry) => entry.path)).size, source.files.length);
  assert.ok(
    source.files.some((entry) => entry.path === "skills/xlsx-viewer/SKILL.md"),
    "来源记录缺少 xlsx-viewer/SKILL.md",
  );
  for (const entry of source.files) {
    const bytes = await readFile(join(PLUGIN_DIR, entry.path));
    assert.equal(entry.bytes, bytes.byteLength, `${entry.path} 字节数不符`);
    assert.equal(
      entry.sha256,
      createHash("sha256").update(bytes).digest("hex"),
      `${entry.path} SHA-256 不符`,
    );
  }
});
