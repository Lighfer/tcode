import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  REMOTE_AGENT_OFFICIAL_PLUGIN_PACKAGE_NAMES,
  REMOTE_AGENT_OFFICIAL_PLUGIN_REQUIRED_RELATIVE_PATHS,
} from "../src/remote/tcodeAgentOfficialPluginAssets.js";

const DESIGN_REQUIRED_SEED_PATHS = [
  "skills/design/SKILL.md",
  "skills/design/references/app.md",
  "skills/design/references/catalog.md",
  "skills/design/references/check.md",
  "skills/design/references/create.md",
  "skills/design/references/deck.md",
  "skills/design/references/design-system.md",
  "skills/design/references/interact.md",
  "skills/design/references/motion.md",
  "skills/design/references/page.md",
  "skills/design/references/redesign.md",
  "skills/design/scripts/adapt-canvas.mjs",
  "skills/design/scripts/audit-page.js",
  "skills/design/scripts/audit.mjs",
  "skills/design/scripts/design-lint.mjs",
  "skills/design/scripts/design-tokens.mjs",
  "skills/design/scripts/import-design-system.mjs",
  "skills/design/scripts/probe.js",
  "hooks/hooks.json",
  "hooks/run-hook.cmd",
  "hooks/design-rules",
] as const;

test("远端官方插件资产清单注册 design-plugin 0.8.0 且排除禁用的 zcode-site/image-search", () => {
  const packages: readonly string[] = REMOTE_AGENT_OFFICIAL_PLUGIN_PACKAGE_NAMES;
  assert.ok(packages.includes("design-plugin"));
  assert.ok(!packages.includes("zcode-site-plugin"));
  assert.ok(!packages.includes("image-search-plugin"));

  const designRoot = resolve(import.meta.dirname, "../../../apps/tcode-cli/packages/design-plugin");
  const manifest = JSON.parse(
    readFileSync(resolve(designRoot, ".tcode-plugin/plugin.json"), "utf8"),
  ) as { version?: string };
  assert.equal(manifest.version, "0.8.0");
});

test("design-plugin 远端必需路径覆盖全部 21 个本地 seed 文件且均真实存在于源码树", () => {
  const remote = new Set<string>(REMOTE_AGENT_OFFICIAL_PLUGIN_REQUIRED_RELATIVE_PATHS);
  const missingFromRemote = DESIGN_REQUIRED_SEED_PATHS.map((p) => `design-plugin/${p}`).filter(
    (p) => !remote.has(p),
  );
  assert.deepEqual(missingFromRemote, []);
  assert.equal(
    DESIGN_REQUIRED_SEED_PATHS.filter((p) => p.startsWith("skills/design/references/")).length,
    10,
  );
  assert.equal(
    DESIGN_REQUIRED_SEED_PATHS.filter((p) => p.startsWith("skills/design/scripts/")).length,
    7,
  );

  const designRoot = resolve(import.meta.dirname, "../../../apps/tcode-cli/packages/design-plugin");
  for (const relativePath of DESIGN_REQUIRED_SEED_PATHS) {
    assert.ok(
      existsSync(resolve(designRoot, relativePath)),
      `design-plugin 缺失必需文件: ${relativePath}`,
    );
  }
});
