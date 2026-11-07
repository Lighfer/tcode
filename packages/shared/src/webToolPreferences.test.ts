import assert from "node:assert/strict";
import { test } from "node:test";
import { CONFIG_BACKUP_PORTABLE_SETTING_KEYS } from "./config-backup.js";
import { tcodeSessionRuntimePreferencesResultSchema } from "./tcode-protocol/index.js";
import { appSettingsPatchSchema, appSettingsSchema } from "./validationAppSettings.js";

test("联网工具设置默认关闭", () => {
  const settings = appSettingsSchema.parse({});
  assert.equal(settings.webFetchEnabled, false);
  assert.equal(settings.webFetchPrivateNetworkEnabled, false);
  assert.equal(settings.webSearchEnabled, false);
});

test("设置补丁可以单独开启联网工具", () => {
  const patch = appSettingsPatchSchema.parse({ webFetchEnabled: true });
  assert.equal(patch.webFetchEnabled, true);
  assert.equal(patch.webFetchPrivateNetworkEnabled, undefined);
  assert.equal(patch.webSearchEnabled, undefined);
});

test("设置补丁可以单独开启网页抓取的内网访问", () => {
  const patch = appSettingsPatchSchema.parse({ webFetchPrivateNetworkEnabled: true });
  assert.equal(patch.webFetchPrivateNetworkEnabled, true);
  assert.equal(patch.webFetchEnabled, undefined);
});

test("旧 Host 缺少联网字段的运行时偏好按关闭解析", () => {
  const preferences = tcodeSessionRuntimePreferencesResultSchema.parse({
    nativeSearchEnhancementsEnabled: true,
  });
  assert.equal(preferences.webFetchEnabled, false);
  assert.equal(preferences.webFetchPrivateNetworkEnabled, false);
  assert.equal(preferences.webSearchEnabled, false);
});

test("运行时偏好原样带出网页抓取的内网访问取值", () => {
  const preferences = tcodeSessionRuntimePreferencesResultSchema.parse({
    nativeSearchEnhancementsEnabled: true,
    webFetchEnabled: true,
    webFetchPrivateNetworkEnabled: true,
  });
  assert.equal(preferences.webFetchPrivateNetworkEnabled, true);
});

test("联网工具开关随配置备份迁移", () => {
  assert.ok(CONFIG_BACKUP_PORTABLE_SETTING_KEYS.includes("webFetchEnabled"));
  assert.ok(CONFIG_BACKUP_PORTABLE_SETTING_KEYS.includes("webFetchPrivateNetworkEnabled"));
  assert.ok(CONFIG_BACKUP_PORTABLE_SETTING_KEYS.includes("webSearchEnabled"));
});
