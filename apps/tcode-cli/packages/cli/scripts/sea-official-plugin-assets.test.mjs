import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  collectSeaOfficialPluginAssets,
  officialSeaPlugins,
  seaOfficialPluginAssetPrefix,
} from "./sea-official-plugin-assets.mjs";

test("rejects an incomplete design SEA seed and enforces node-repl-host 0.7.2 build-identity", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tcode-sea-plugin-assets-"));
  const root = join(directory, "root");
  const stagingDirectory = join(directory, "staging");

  try {
    const nodeReplHost = officialSeaPlugins.find((entry) => entry.name === "node-repl-host");
    assert.equal(nodeReplHost?.version, "0.7.2");
    assert.ok(nodeReplHost?.requiredRuntimePaths?.includes("dist/build-identity.json"));

    const designEntry = officialSeaPlugins.find((entry) => entry.name === "design");
    assert.equal(designEntry?.version, "0.8.0");
    assert.equal(designEntry?.requiresRuntime, false);
    assert.equal(designEntry?.requiredSeedPaths?.length, 21);

    for (const entry of officialSeaPlugins) {
      await writeTestFile(root, join(entry.rootPath, ".tcode-plugin/plugin.json"), "{}");
      if (entry.name === "design") continue;
      for (const seedPath of entry.requiredSeedPaths ?? []) {
        await writeTestFile(root, join(entry.rootPath, seedPath), "");
      }
      for (const runtimePath of entry.requiredRuntimePaths ?? []) {
        await writeTestFile(root, join(entry.rootPath, runtimePath), "{}");
      }
    }

    await assert.rejects(
      collectSeaOfficialPluginAssets({ root, stagingDirectory }),
      /Missing design required seed asset.*skills[/\\]design[/\\]SKILL\.md/u,
    );
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("browser-use SEA assets require and embed docs/chrome-extension.md", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tcode-sea-browser-use-assets-"));
  const root = join(directory, "root");
  const stagingDirectory = join(directory, "staging");
  const browserUse = officialSeaPlugins.find((entry) => entry.name === "browser-use");
  assert.ok(browserUse);
  assert.ok(browserUse.requiredRuntimePaths?.includes("docs/chrome-extension.md"));

  try {
    for (const entry of officialSeaPlugins) {
      await writeTestFile(root, join(entry.rootPath, ".tcode-plugin/plugin.json"), "{}");
      for (const seedPath of entry.requiredSeedPaths ?? []) {
        await writeTestFile(root, join(entry.rootPath, seedPath), "");
      }
      for (const runtimePath of entry.requiredRuntimePaths ?? []) {
        if (entry.name === "browser-use" && runtimePath === "docs/chrome-extension.md") continue;
        await writeTestFile(root, join(entry.rootPath, runtimePath), "{}");
      }
    }

    await assert.rejects(
      collectSeaOfficialPluginAssets({ requireRuntime: true, root, stagingDirectory }),
      /Missing browser-use runtime asset.*docs[/\\]chrome-extension\.md/u,
    );

    await writeTestFile(
      root,
      join(browserUse.rootPath, "docs/chrome-extension.md"),
      "fixture:chrome-extension",
    );
    const { assets, manifest } = await collectSeaOfficialPluginAssets({
      requireRuntime: true,
      root,
      stagingDirectory,
    });
    const browserEntry = manifest.plugins.find((entry) => entry.name === "browser-use");
    assert.ok(
      browserEntry?.files.some((file) => file.path === "docs/chrome-extension.md"),
      "SEA 清单应包含 Browser Use 扩展文档",
    );
    const assetKey =
      `${seaOfficialPluginAssetPrefix}${browserUse.marketplace}/${browserUse.name}/` +
      `${browserUse.version}/docs/chrome-extension.md`;
    assert.equal(
      assets[assetKey],
      join(root, ...browserUse.rootPath.split("/"), "docs/chrome-extension.md"),
    );
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

async function writeTestFile(root, relativePath, content) {
  const filePath = join(root, ...String(relativePath).split("/"));
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}
