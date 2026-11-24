import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ProviderConfig, type ProviderId } from "@tcode/provider";
import { NodePersonalProviderConfigRepository } from "../src/personal-provider-config-repository.js";

test("NodePersonalProviderConfigRepository commitGuard 保护写入并在失败时保留旧文件", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-provider-guard-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filePath = join(dir, "personal-providers.json");
  let guardInvocations = 0;
  let shouldFailGuard = false;

  const repo = new NodePersonalProviderConfigRepository({
    filePath,
    pollingIntervalMs: false,
    commitGuard: async (write) => {
      guardInvocations += 1;
      if (shouldFailGuard) throw new Error("credential write rejected");
      await write();
    },
  });
  t.after(() => repo.dispose());

  const initialSnapshot = await repo.update((current) => ({
    ...current,
    providers: current.providers.set(
      "custom-1" as ProviderId,
      new ProviderConfig({ visibility: "visible" }),
    ),
  }));
  assert.equal(guardInvocations, 1);
  assert.equal(initialSnapshot.providers.keys().length, 1);
  const persistedBeforeFailure = await readFile(filePath, "utf8");

  shouldFailGuard = true;
  await assert.rejects(
    repo.update((current) => ({
      ...current,
      providers: current.providers.set(
        "custom-2" as ProviderId,
        new ProviderConfig({ visibility: "hidden" }),
      ),
    })),
    /credential write rejected/,
  );
  assert.equal(guardInvocations, 2);
  assert.equal(await readFile(filePath, "utf8"), persistedBeforeFailure);
});
