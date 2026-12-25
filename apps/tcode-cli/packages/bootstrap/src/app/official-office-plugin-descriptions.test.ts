import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OFFICIAL_PLUGIN_DEFINITIONS } from "./official-plugin-definitions.js";

const PACKAGES_DIR = fileURLToPath(new URL("../../../", import.meta.url));

const OFFICE_PLUGIN_NAMES = ["documents", "pdf", "presentations", "spreadsheets"] as const;

/**
 * 内置办公插件的商店条目必须带本地化说明：设置页与输入框“+”菜单只读商店条目的 description_i18n，
 * 缺失时会回退到 manifest 里写着“published as an official ZCode plugin”的英文原句。
 * 条目内容与 manifest 的 description_i18n 保持一致，避免两处说明各自漂移。
 */
for (const name of OFFICE_PLUGIN_NAMES) {
  test(`内置 ${name} 插件的商店说明与 manifest 的多语言说明一致`, async () => {
    const definition = OFFICIAL_PLUGIN_DEFINITIONS.find((item) => item.name === name);
    assert.ok(definition, `未找到内置插件 ${name} 的定义`);

    const manifest = JSON.parse(
      await readFile(join(PACKAGES_DIR, `${name}-plugin`, ".tcode-plugin", "plugin.json"), "utf8"),
    ) as { description_i18n?: Record<string, string> };

    assert.ok(manifest.description_i18n?.["zh-CN"], `${name} 的 manifest 缺少中文说明`);
    assert.deepEqual(definition.listing?.description_i18n, manifest.description_i18n);
    assert.equal((manifest as { agents?: unknown }).agents, undefined);
    assert.equal(definition.requiredSeedPaths?.includes("agents/visual-judge.md") ?? false, false);
    await assert.rejects(
      access(join(PACKAGES_DIR, `${name}-plugin`, "agents", "visual-judge.md")),
      /ENOENT/,
    );
  });
}
