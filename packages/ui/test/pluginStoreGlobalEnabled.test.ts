import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { TCodePluginInfo } from "@tcode/shared";
import type { IPluginManagementService } from "@tcode/services";
import { createPluginManagementStore } from "../src/store/pluginManagementStore.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");
type PluginViewParams = Parameters<IPluginManagementService["listPlugins"]>[0];
type SetPluginEnabledParams = Parameters<IPluginManagementService["setPluginEnabled"]>[0];

function makePlugin(enabled: boolean): TCodePluginInfo {
  return {
    id: "demo@market",
    name: "demo",
    enabled,
    source: "cache",
    marketplace: "market",
    skillRootCount: 0,
    commandRootCount: 0,
    mcpServerNames: [],
    rootPath: "/plugins/demo",
  };
}

function createFakeService() {
  let enabled = false;
  const listCalls: PluginViewParams[] = [];
  const overviewCalls: PluginViewParams[] = [];
  const enabledCalls: SetPluginEnabledParams[] = [];
  const service = {
    listPlugins: async (params: PluginViewParams) => {
      listCalls.push(params);
      return { plugins: [makePlugin(enabled)], diagnostics: [] };
    },
    getPluginsOverview: async (params: PluginViewParams) => {
      overviewCalls.push(params);
      return {
        marketplaces: [],
        availablePlugins: [],
        installedPlugins: [],
        restorableBuiltins: [],
        diagnostics: [],
        capability: { supported: true },
      };
    },
    setPluginEnabled: async (params: SetPluginEnabledParams) => {
      enabledCalls.push(params);
      enabled = params.enabled;
      return { plugin: makePlugin(params.enabled), enabled: params.enabled };
    },
  } as unknown as IPluginManagementService;
  return {
    service,
    listCalls,
    overviewCalls,
    enabledCalls,
    setStoredEnabled(value: boolean) {
      enabled = value;
    },
  };
}

test("插件市场启用/停用写入 user 作用域并刷新 user 投影", async () => {
  const fake = createFakeService();
  const store = createPluginManagementStore(fake.service);

  await store.getState().initialize({
    workspacePath: "/repo",
    workspaceIdentity: "local:/repo",
    authorityKey: "local",
    configScope: "user",
    pluginService: fake.service,
  });
  fake.listCalls.length = 0;
  fake.overviewCalls.length = 0;

  const succeeded = await store.getState().setEnabled("demo@market", true, fake.service, "user");

  assert.equal(succeeded, true);
  assert.deepEqual(
    fake.enabledCalls.map((call) => call.scope),
    ["user"],
  );
  assert.equal(fake.listCalls.at(-1)?.configScope, "user");
  assert.equal(fake.overviewCalls.at(-1)?.configScope, "user");
  assert.equal(store.getState().plugins[0]?.enabled, true);
});

test("插件管理传入 workspace 作用域时仍写工作区覆盖并刷新工作区投影", async () => {
  const fake = createFakeService();
  const store = createPluginManagementStore(fake.service);

  await store.getState().initialize({
    workspacePath: "/repo",
    workspaceIdentity: "local:/repo",
    authorityKey: "local",
    configScope: "workspace",
    pluginService: fake.service,
  });
  fake.setStoredEnabled(true);
  await store.getState().refresh(fake.service);
  fake.listCalls.length = 0;
  fake.overviewCalls.length = 0;

  const succeeded = await store
    .getState()
    .setEnabled("demo@market", false, fake.service, "workspace");

  assert.equal(succeeded, true);
  assert.deepEqual(
    fake.enabledCalls.map((call) => call.scope),
    ["workspace"],
  );
  assert.equal(fake.listCalls.at(-1)?.configScope, "workspace");
  assert.equal(fake.overviewCalls.at(-1)?.configScope, "workspace");
});

test("插件市场页面不写工作区覆盖，卡片与打开 UI 前启用都走 user 作用域", async () => {
  const storePage = await readFile(join(UI_SRC_DIR, "settings/PluginStorePage.tsx"), "utf8");

  assert.match(storePage, /configScope: "user"/u);
  assert.match(storePage, /setEnabled\(pluginId, enabled, pluginManagementService, "user"\)/u);
  assert.match(storePage, /onSetEnabled: \(pluginId, enabled\) => void handleSetEnabled/u);
  assert.match(storePage, /setPluginEnabledForUser\(item\.id, true\)/u);
  assert.match(storePage, /togglingPluginId,/u);
  assert.doesNotMatch(storePage, /setEnabled\([^)]*"workspace"/u);

  const pluginsSection = await readFile(join(UI_SRC_DIR, "settings/PluginsSection.tsx"), "utf8");
  assert.match(
    pluginsSection,
    /setEnabled\(pluginId, enabled, pluginManagementService, configScope\)/u,
  );
});
