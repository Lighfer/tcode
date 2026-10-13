import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createSettingsPageConfig,
  resolveSettingsSectionForPlatform,
} from "./settingsPageConfig.js";
import { resolveSettingsSection } from "@/lib/settingsNavigation.js";

test("Windows 本地桌面导航可到达电脑控制设置", () => {
  const { settingsSections } = createSettingsPageConfig({
    isDesktop: true,
    isWindowsDesktop: true,
  });
  assert.ok(settingsSections.some((section) => section.id === "computerUse"));
  assert.equal(resolveSettingsSection("computerUse"), "computerUse");
  assert.equal(resolveSettingsSectionForPlatform("computerUse", settingsSections), "computerUse");
});

test("未交付的平台不会通过导航出现电脑控制入口", () => {
  for (const options of [{}, { isDesktop: true }, { isDesktop: true, isMacDesktop: true }]) {
    const { settingsSections } = createSettingsPageConfig(options);
    assert.equal(
      settingsSections.some((section) => section.id === "computerUse"),
      false,
    );
    assert.equal(resolveSettingsSectionForPlatform("computerUse", settingsSections), "general");
  }
});
