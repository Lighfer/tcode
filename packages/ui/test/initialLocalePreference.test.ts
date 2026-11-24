import assert from "node:assert/strict";
import test from "node:test";
import { resolveInitialLocalePreference } from "../src/i18n/initialLocalePreference.js";

test("没有启动参数和缓存时首帧使用简体中文", () => {
  assert.equal(resolveInitialLocalePreference({ storedPreference: null }), "zh-CN");
});

test("窗口启动参数优先于本地缓存", () => {
  assert.equal(
    resolveInitialLocalePreference({ initialLocale: "en-US", storedPreference: "zh-CN" }),
    "en-US",
  );
});

test("本地缓存的跟随系统偏好被保留", () => {
  assert.equal(resolveInitialLocalePreference({ storedPreference: "system" }), "system");
});

test("首帧启动参数或缓存命中已屏蔽语言 ja-JP 时安全收敛为 en-US", () => {
  assert.equal(
    resolveInitialLocalePreference({ initialLocale: "ja-JP", storedPreference: "zh-CN" }),
    "en-US",
  );
  assert.equal(resolveInitialLocalePreference({ storedPreference: "ja-JP" }), "en-US");
});
