import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const VISUALIZE_SKILL_ROOT = fileURLToPath(new URL("../skills/visualize/", import.meta.url));

test("visualize 技能与参考文档禁止残留 window.zcode / zcode:set_globals，并统一使用 window.tcode / tcode:set_globals", async () => {
  for (const relativePath of ["SKILL.md", "references/api.md"]) {
    const content = await readFile(join(VISUALIZE_SKILL_ROOT, relativePath), "utf8");
    assert.doesNotMatch(content, /window\.zcode/u, `${relativePath} 不应再引用 window.zcode`);
    assert.doesNotMatch(
      content,
      /zcode:set_globals/u,
      `${relativePath} 不应再引用 zcode:set_globals`,
    );
    assert.match(
      content,
      /window\.tcode\.widgetState/u,
      `${relativePath} 应使用 window.tcode.widgetState`,
    );
    assert.match(
      content,
      /window\.tcode\.setWidgetState/u,
      `${relativePath} 应使用 window.tcode.setWidgetState`,
    );
    assert.match(
      content,
      /window\.tcode\.sendFollowUpMessage/u,
      `${relativePath} 应使用 window.tcode.sendFollowUpMessage`,
    );
    assert.match(
      content,
      /window\.tcode\.openExternal/u,
      `${relativePath} 应使用 window.tcode.openExternal`,
    );
    assert.match(content, /tcode:set_globals/u, `${relativePath} 应使用 tcode:set_globals`);
  }
});
