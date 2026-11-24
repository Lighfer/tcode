import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PACKAGES_DIR = fileURLToPath(new URL("../../", import.meta.url));

const OFFICE_SKILLS = [
  ["documents-plugin", "skills/docx/SKILL.md"],
  ["pdf-plugin", "skills/pdf/SKILL.md"],
  ["presentations-plugin", "skills/pptx/SKILL.md"],
  ["spreadsheets-plugin", "skills/xlsx/SKILL.md"],
] as const;

test("四款办公插件 SKILL.md 全部使用 ::tcode-file-citation，禁止残留 ::zcode-file-citation", async () => {
  for (const [pkg, skillPath] of OFFICE_SKILLS) {
    const content = await readFile(join(PACKAGES_DIR, pkg, skillPath), "utf8");
    assert.doesNotMatch(
      content,
      /::zcode-file-citation/u,
      `${pkg}/${skillPath} 不应再包含 ::zcode-file-citation`,
    );
    assert.match(
      content,
      /::tcode-file-citation/u,
      `${pkg}/${skillPath} 应包含 ::tcode-file-citation`,
    );
  }
});

test("office-runtime UI 文案统一为 TCode，并保留宿主兼容协议键 zcode/csp、zcode/surface、zcode/truncated", async () => {
  const i18nSource = await readFile(join(PACKAGES_DIR, "office-runtime/ui/i18n.ts"), "utf8");
  assert.doesNotMatch(i18nSource, /ZCode did not accept/u);
  assert.doesNotMatch(i18nSource, /ZCode 未接受/u);
  assert.match(i18nSource, /TCode did not accept the reference\./u);
  assert.match(i18nSource, /TCode 未接受该引用。/u);

  const serverSource = await readFile(
    join(PACKAGES_DIR, "office-runtime/src/adapters/server.ts"),
    "utf8",
  );
  const hostSource = await readFile(join(PACKAGES_DIR, "office-runtime/ui/host.ts"), "utf8");
  const mainSource = await readFile(join(PACKAGES_DIR, "office-runtime/ui/main.tsx"), "utf8");
  assert.match(serverSource, /"zcode\/csp"/u);
  assert.match(hostSource, /"zcode\/surface"/u);
  assert.match(mainSource, /"zcode\/truncated"/u);
});
