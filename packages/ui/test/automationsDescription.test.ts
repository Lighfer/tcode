import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

test("自动化页头说明不再宣传不可用的闲时任务", () => {
  assert.doesNotMatch(zhCN["automations.description"], /闲时/);
  assert.doesNotMatch(enUS["automations.description"], /idle time|off-peak/i);
});
