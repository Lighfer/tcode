import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveBrowserReloadControl } from "../src/embeddedBrowserHelpers.js";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

test("页面空闲时工具栏这一位是刷新", () => {
  assert.deepEqual(resolveBrowserReloadControl(false), {
    mode: "reload",
    titleId: "browser.reload",
  });
});

test("页面加载中这一位变成停止加载，用户能区分卡住与仍在加载", () => {
  assert.deepEqual(resolveBrowserReloadControl(true), {
    mode: "stop",
    titleId: "browser.stopLoading",
  });
});

test("停止加载的标题在中英文下都有文案", () => {
  assert.equal(zhCN["browser.stopLoading"], "停止加载");
  assert.equal(enUS["browser.stopLoading"], "Stop loading");
});
