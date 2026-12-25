import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PLUGIN_DIR = fileURLToPath(new URL("../", import.meta.url));
const PDF_SKILL_DIR = join(PLUGIN_DIR, "skills", "pdf");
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

test("pdf-viewer 技能描述真实查看工具、锚点与只读边界", async () => {
  const content = await read("skills/pdf-viewer/SKILL.md");
  assert.match(content, /^---\nname: pdf-viewer\ndescription: .+\n---\n/u);
  for (const tool of VIEWER_TOOLS) {
    assert.ok(content.includes(`\`${tool}(`), `缺少查看工具说明：${tool}`);
  }
  assert.match(content, /`page:N` or `page:N-M`/u);
  assert.match(content, /viewer is read-only/u);
  assert.match(content, /TCode Desktop local workspaces/u);
  assert.doesNotMatch(content, /ZCode/u);
});

test("PDF 技能文档不含在线安装命令与在线字体链接", () => {
  const markdownFiles = listFiles(PDF_SKILL_DIR, (file) => file.endsWith(".md"));
  assert.ok(markdownFiles.length > 10);
  for (const file of markdownFiles) {
    const content = readFileSync(file, "utf8");
    assert.doesNotMatch(content, ONLINE_INSTALL, `${file} 仍包含在线安装命令`);
    assert.doesNotMatch(
      content,
      /fonts\.googleapis\.com|fonts\.gstatic\.com|googleapis\.com\/icon/iu,
      `${file} 仍包含在线字体指引`,
    );
    assert.doesNotMatch(
      content,
      /Google Fonts guaranteed|Always load .*via Google Fonts|ask before installing/iu,
      `${file} 仍保留上游在线字体/安装承诺`,
    );
  }

  const academic = readFileSync(join(PDF_SKILL_DIR, "briefs", "academic.md"), "utf8");
  assert.match(academic, /只使用本地缓存|only-cached/u);
  assert.doesNotMatch(academic, /auto-downloads fonts|First compilation downloads packages/u);

  const creative = readFileSync(join(PDF_SKILL_DIR, "briefs", "creative.md"), "utf8");
  assert.match(creative, /offline media|离线介质/u);
  assert.doesNotMatch(creative, /installing Playwright and downloading/u);

  const process = readFileSync(join(PDF_SKILL_DIR, "briefs", "process.md"), "utf8");
  assert.match(process, /tcode_libreoffice\.py/u);
  assert.doesNotMatch(process, /^\s*soffice\s+--headless/mu);
  assert.doesNotMatch(process, /post-install-failure|LibreOffice install attempt/u);
});

test("pdf.py 经统一启动器调用 LibreOffice 且不打印在线安装命令", async () => {
  const script = await read("skills/pdf/scripts/pdf.py");
  const launcher = await read("scripts/tcode_libreoffice.py");
  assert.match(launcher, /class LibreOfficeUnavailable/u);
  assert.match(script, /from tcode_libreoffice import/u);
  assert.match(script, /async def _convert_office_with_runtime/u);
  assert.doesNotMatch(script, /_locate_soffice|_SOFFICE_CANDIDATES/u);
  assert.doesNotMatch(script, ONLINE_INSTALL);
  assert.doesNotMatch(script, /tectonic-typesetting\.github\.io/u);
});

test("来源记录版本与本地文件摘要真实对应", async () => {
  const pkg = JSON.parse(await read("package.json"));
  const source = JSON.parse(await read("references/upstream-source.json"));
  assert.equal(source.sourceCommit, EXPECTED_SOURCE_COMMIT);
  assert.equal(source.version, pkg.version);
  assert.doesNotMatch(source.productionSkills, /固定a9/u);
  assert.equal(new Set(source.files.map((entry) => entry.path)).size, source.files.length);
  assert.ok(
    source.files.some((entry) => entry.path === "skills/pdf-viewer/SKILL.md"),
    "来源记录缺少 pdf-viewer/SKILL.md",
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
