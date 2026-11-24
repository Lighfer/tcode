import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

test("主进程入口在应用 Chromium 网络策略之后、首次主窗口创建之前发起灰度配置预热", async () => {
  const source = await readFile(new URL("./index.ts", import.meta.url), "utf8");
  const networkPolicyAt = source.indexOf("await applyDesktopChromiumNetworkPolicies(");
  const refreshAt = source.indexOf("desktopContextPromptRollout?.refresh()");
  const firstWindowAt = source.indexOf('primaryWindowCoordinator.ensurePrimaryWindow("app-ready")');

  assert.ok(networkPolicyAt >= 0, "主进程入口缺少 applyDesktopChromiumNetworkPolicies");
  assert.ok(refreshAt >= 0, "主进程入口缺少 desktopContextPromptRollout?.refresh()");
  assert.ok(firstWindowAt >= 0, "主进程入口缺少 ensurePrimaryWindow");
  assert.ok(refreshAt > networkPolicyAt, "灰度预热必须晚于 Chromium 代理与 CA 策略应用");
  assert.ok(refreshAt < firstWindowAt, "灰度预热必须早于首次主窗口与 Host 创建");
});
