import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { refreshModelProviderSection } from "../src/settings/model-provider-section/modelProviderActions.js";

test("刷新成功后通知界面显示已刷新", async () => {
  const results: string[] = [];

  await refreshModelProviderSection({
    refresh: async () => {},
    notify: (result) => results.push(result),
  });

  assert.deepEqual(results, ["refreshed"]);
});

test("两种结果的提示文案在中英文里都存在", () => {
  for (const key of ["settings.modelProvider.refreshed", "settings.modelProvider.refreshFailed"]) {
    assert.ok(zhCN[key], `中文缺少 ${key}`);
    assert.ok(enUS[key], `英文缺少 ${key}`);
  }
});

test("刷新失败时通知界面显示失败，而不是静默吞掉", async () => {
  const results: string[] = [];

  await refreshModelProviderSection({
    refresh: async () => {
      throw new Error("读取供应商列表失败");
    },
    notify: (result) => results.push(result),
  });

  assert.deepEqual(results, ["failed"]);
});
