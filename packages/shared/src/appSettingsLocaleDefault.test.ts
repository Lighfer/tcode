import assert from "node:assert/strict";
import test from "node:test";
import { appSettingsSchema } from "./validationAppSettings.js";

test("全新配置默认使用简体中文偏好", () => {
  const settings = appSettingsSchema.parse({});
  assert.equal(settings.localePreference, "zh-CN");
  assert.equal(settings.locale, "zh-CN");
});

test("已落盘的跟随系统偏好保持不变", () => {
  const settings = appSettingsSchema.parse({ localePreference: "system", locale: "en-US" });
  assert.equal(settings.localePreference, "system");
  assert.equal(settings.locale, "en-US");
});

test("已落盘的英文偏好保持不变", () => {
  const settings = appSettingsSchema.parse({ localePreference: "en-US", locale: "en-US" });
  assert.equal(settings.localePreference, "en-US");
});

test("只有 locale 的旧配置把 locale 当作显式偏好", () => {
  const settings = appSettingsSchema.parse({ locale: "en-US" });
  assert.equal(settings.localePreference, "en-US");
});
