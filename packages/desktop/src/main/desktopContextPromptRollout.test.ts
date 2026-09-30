import assert from "node:assert/strict";
import test from "node:test";
import { createDesktopContextPromptRollout } from "./desktopContextPromptRollout.js";

const logger = { warn() {} };

function createRollout(fetchConfig: (signal: AbortSignal) => Promise<unknown>) {
  return createDesktopContextPromptRollout({ fetchConfig, logger, timeoutMs: 200 });
}

test("配置服务不可达时保持开启", async () => {
  const rollout = createRollout(() => Promise.reject(new Error("connect ECONNREFUSED")));
  assert.equal(rollout.getSnapshot().enabled, true);
  assert.equal((await rollout.refresh()).enabled, true);
});

test("配置服务响应超时时保持开启", async () => {
  const rollout = createRollout(() => new Promise(() => {}));
  assert.equal((await rollout.awaitFirstDecision(500)).enabled, true);
});

test("配置服务明确关闭时停用", async () => {
  const rollout = createRollout(async () => ({
    code: 0,
    data: { configs: { desktopContextPrompt: { enabled: false } } },
  }));
  assert.equal((await rollout.refresh()).enabled, false);
});

test("配置服务成功响应但未下发该配置时停用", async () => {
  const rollout = createRollout(async () => ({ code: 0, data: { configs: {} } }));
  assert.equal((await rollout.refresh()).enabled, false);
});

test("配置服务下发开启与配置版本", async () => {
  const rollout = createRollout(async () => ({
    code: 0,
    data: { configs: { desktopContextPrompt: { enabled: true, config_version: "hub" } } },
  }));
  assert.deepEqual(await rollout.refresh(), { enabled: true, configVersion: "hub" });
});
