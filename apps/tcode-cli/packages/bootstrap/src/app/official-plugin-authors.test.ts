import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OFFICIAL_PLUGIN_DEFINITIONS } from "./official-plugin-definitions.js";

const PACKAGES_DIR = fileURLToPath(new URL("../../../", import.meta.url));

async function readBundledManifestAuthors(): Promise<Array<{ dir: string; author: unknown }>> {
  const entries = await readdir(PACKAGES_DIR, { withFileTypes: true });
  const manifests: Array<{ dir: string; author: unknown }> = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const text = await readFile(
      join(PACKAGES_DIR, entry.name, ".tcode-plugin", "plugin.json"),
      "utf8",
    ).catch(() => undefined);
    if (text === undefined) continue;
    manifests.push({ dir: entry.name, author: (JSON.parse(text) as { author?: unknown }).author });
  }
  return manifests;
}

test("随包内置插件的 manifest 作者统一为 TCode", async () => {
  const manifests = await readBundledManifestAuthors();

  assert.ok(manifests.length >= 3, "应至少发现 node-repl-host、browser-use、plugin-creator");
  for (const { dir, author } of manifests) {
    assert.deepEqual(author, { name: "TCode" }, `${dir} 的 manifest 作者`);
  }
});

test("官方插件商店条目的作者统一为 TCode，且不带外部主页链接", () => {
  const authors = OFFICIAL_PLUGIN_DEFINITIONS.flatMap((definition) =>
    definition.listing?.author ? [definition.listing.author] : [],
  );

  assert.ok(authors.length > 0);
  for (const author of authors) {
    assert.deepEqual(author, { name: "TCode" });
  }
});
