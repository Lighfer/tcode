import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { importRepoModule } from "./repoModules.js";

test("Hub 版本与客户端版本分别管理", async () => {
  const { readHubVersion } = await importRepoModule<{ readHubVersion(): Promise<string> }>(
    "apps/tcode-hub/scripts/image-package/hubVersion.mjs",
  );
  const version = await readHubVersion();
  const client = JSON.parse(
    await readFile(new URL("../../../package.json", import.meta.url), "utf8"),
  );
  assert.equal(version, "0.3.3");
  const desktop = JSON.parse(
    await readFile(new URL("../../../packages/desktop/package.json", import.meta.url), "utf8"),
  );
  assert.equal(client.version, desktop.version);
  assert.notEqual(version, client.version);
});
