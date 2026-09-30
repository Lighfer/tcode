import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT_PLATFORM_EFFECTS_SOURCE = join(
  dirname(fileURLToPath(import.meta.url)),
  "../src/root/useRootPlatformEffects.ts",
);

test("Root 平台监听恰好发出一次 renderer 就绪信号，且晚于 deep link 监听注册", async () => {
  const source = await readFile(ROOT_PLATFORM_EFFECTS_SOURCE, "utf8");
  const readyCallMarker = "platform.notifyRendererReady()";

  assert.equal(source.split(readyCallMarker).length - 1, 1);

  const readyCallIndex = source.indexOf(readyCallMarker);
  const openWorkspaceListenerIndex = source.indexOf("platform.onOpenWorkspacePath(");
  const shareImportListenerIndex = source.indexOf("platform.onShareImport(");
  assert.ok(openWorkspaceListenerIndex >= 0 && openWorkspaceListenerIndex < readyCallIndex);
  assert.ok(shareImportListenerIndex >= 0 && shareImportListenerIndex < readyCallIndex);
});
