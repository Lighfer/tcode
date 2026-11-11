import assert from "node:assert/strict";
import test from "node:test";
import { CONFIG_BACKUP_PORTABLE_SETTING_KEYS } from "./config-backup.js";
import { appSettingsPatchSchema, appSettingsSchema } from "./validationAppSettings.js";

test("Explorer 右键菜单设置缺省为关闭，旧配置不会被默认注册", () => {
  assert.equal(appSettingsSchema.parse({}).windowsExplorerContextMenuEnabled, false);
  assert.equal(
    appSettingsSchema.parse({ closeToTrayOnWindows: true }).windowsExplorerContextMenuEnabled,
    false,
  );
});

test("Explorer 右键菜单设置显式开启后保持不变", () => {
  assert.equal(
    appSettingsSchema.parse({ windowsExplorerContextMenuEnabled: true })
      .windowsExplorerContextMenuEnabled,
    true,
  );
});

test("设置补丁只接受布尔值", () => {
  assert.deepEqual(appSettingsPatchSchema.parse({ windowsExplorerContextMenuEnabled: true }), {
    windowsExplorerContextMenuEnabled: true,
  });
  assert.equal(
    appSettingsPatchSchema.safeParse({ windowsExplorerContextMenuEnabled: "yes" }).success,
    false,
  );
});

test("Explorer 右键菜单是本机注册表状态，不进入配置备份的可移植设置", () => {
  assert.equal(
    (CONFIG_BACKUP_PORTABLE_SETTING_KEYS as readonly string[]).includes(
      "windowsExplorerContextMenuEnabled",
    ),
    false,
  );
});
