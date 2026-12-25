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

function read(relativePath) {
  return readFile(join(PLUGIN_DIR, relativePath), "utf8");
}

test("docx-viewer 技能描述真实查看工具、锚点与只读边界", async () => {
  const content = await read("skills/docx-viewer/SKILL.md");
  assert.match(content, /^---\nname: docx-viewer\ndescription: .+\n---\n/u);
  for (const tool of VIEWER_TOOLS) {
    assert.ok(content.includes(`\`${tool}(`), `缺少查看工具说明：${tool}`);
  }
  assert.match(content, /`p:N`.*`p:N-M`/u);
  assert.match(content, /`t:N`.*`t:N\/rRcC`/u);
  assert.match(content, /viewer is read-only/u);
  assert.match(content, /TCode Desktop local workspaces/u);
  assert.doesNotMatch(content, /ZCode/u);
});

test("docx 技能字体说明不使用在线下载指引", async () => {
  const skill = await read("skills/docx/SKILL.md");
  const designSystem = await read("skills/docx/references/design-system.md");
  assert.doesNotMatch(skill, /downloaded fonts only as fallbacks/u);
  assert.doesNotMatch(designSystem, /download SimHei\.ttf/u);
});

test("来源记录版本与本地文件摘要真实对应", async () => {
  const pkg = JSON.parse(await read("package.json"));
  const source = JSON.parse(await read("references/upstream-source.json"));
  assert.equal(source.sourceCommit, EXPECTED_SOURCE_COMMIT);
  assert.equal(source.version, pkg.version);
  assert.doesNotMatch(source.productionSkills, /固定a9/u);
  assert.equal(new Set(source.files.map((entry) => entry.path)).size, source.files.length);
  assert.ok(
    source.files.some((entry) => entry.path === "skills/docx-viewer/SKILL.md"),
    "来源记录缺少 docx-viewer/SKILL.md",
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
