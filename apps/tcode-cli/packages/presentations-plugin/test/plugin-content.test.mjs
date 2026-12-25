import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PLUGIN_DIR = fileURLToPath(new URL("../", import.meta.url));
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

test("pptx-viewer 技能描述真实查看工具、锚点与只读边界", async () => {
  const content = await read("skills/pptx-viewer/SKILL.md");
  assert.match(content, /^---\nname: pptx-viewer\ndescription: .+\n---\n/u);
  for (const tool of VIEWER_TOOLS) {
    assert.ok(content.includes(`\`${tool}(`), `缺少查看工具说明：${tool}`);
  }
  assert.match(content, /`slide:N`.*`slide:N-M`/u);
  assert.match(content, /`slide:N\/shape:ID`/u);
  assert.match(content, /viewer is read-only/u);
  assert.match(content, /TCode Desktop local workspaces/u);
  assert.doesNotMatch(content, /ZCode/u);
});

test("Presentations 离线 setup 存在且替代失效引用", async () => {
  const skill = await read("skills/pptx/SKILL.md");
  const setup = await read("skills/pptx/env_setup/setup.md");
  assert.match(skill, /`env_setup\/setup\.md`/u);
  assert.match(setup, /不自动下载、安装或修改系统 PATH/u);
  assert.match(setup, /check-offline-env\.mjs/u);
  assert.doesNotMatch(setup, ONLINE_INSTALL);
  assert.doesNotMatch(setup, /Homebrew|brew install|apt install|winget install|TUNA|mirrors\./iu);
});

test("Presentations 渲染示例接入统一 LibreOffice 启动器", async () => {
  const skill = await read("skills/pptx/SKILL.md");
  assert.match(skill, /scripts\/tcode_libreoffice\.py" run --timeout 120 -- --convert-to pdf/u);
  assert.doesNotMatch(skill, /^\s*soffice\s+--headless/mu);
  assert.doesNotMatch(skill, /--env:UserInstallation/u);
  assert.match(skill, /隔离/);
});

test("来源记录版本与本地文件摘要真实对应", async () => {
  const pkg = JSON.parse(await read("package.json"));
  const source = JSON.parse(await read("references/upstream-source.json"));
  assert.equal(source.sourceCommit, EXPECTED_SOURCE_COMMIT);
  assert.equal(source.version, pkg.version);
  assert.doesNotMatch(source.productionSkills, /固定a9/u);
  assert.equal(new Set(source.files.map((entry) => entry.path)).size, source.files.length);
  assert.ok(
    source.files.some((entry) => entry.path === "skills/pptx-viewer/SKILL.md"),
    "来源记录缺少 pptx-viewer/SKILL.md",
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
