import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  collectSeaOfficialPluginAssets,
  officialSeaPlugins,
} from "./sea-official-plugin-assets.mjs";

test("rejects an incomplete design SEA seed and enforces node-repl-host 0.7.0 build-identity", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tcode-sea-plugin-assets-"));
  const root = join(directory, "root");
  const stagingDirectory = join(directory, "staging");

  try {
    const nodeReplHost = officialSeaPlugins.find((entry) => entry.name === "node-repl-host");
    assert.equal(nodeReplHost?.version, "0.7.0");
    assert.ok(nodeReplHost?.requiredRuntimePaths?.includes("dist/build-identity.json"));

    const designEntry = officialSeaPlugins.find((entry) => entry.name === "design");
    assert.equal(designEntry?.version, "0.7.2");
    assert.equal(designEntry?.requiresRuntime, false);
    assert.equal(designEntry?.requiredSeedPaths?.length, 15);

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

async function writeTestFile(root, relativePath, content) {
  const filePath = join(root, ...String(relativePath).split("/"));
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}
