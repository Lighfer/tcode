import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeToolDisallowlist, resolveDisabledWebTools } from "./web-tool-policy.js";

test("两个联网开关都关闭时同时屏蔽 WebFetch 与 WebSearch", () => {
  assert.deepEqual(resolveDisabledWebTools({ webFetchEnabled: false, webSearchEnabled: false }), [
    "WebFetch",
    "WebSearch",
  ]);
});

test("只屏蔽仍处于关闭状态的联网工具", () => {
  assert.deepEqual(resolveDisabledWebTools({ webFetchEnabled: true, webSearchEnabled: false }), [
    "WebSearch",
  ]);
  assert.deepEqual(resolveDisabledWebTools({ webFetchEnabled: false, webSearchEnabled: true }), [
    "WebFetch",
  ]);
});

test("两个联网开关都开启时不屏蔽任何工具", () => {
  assert.deepEqual(resolveDisabledWebTools({ webFetchEnabled: true, webSearchEnabled: true }), []);
});

test("合并禁用列表时保留调用方的规则并去重", () => {
  assert.deepEqual(mergeToolDisallowlist(["CronCreate", "WebFetch"], ["WebFetch", "WebSearch"]), [
    "CronCreate",
    "WebFetch",
    "WebSearch",
  ]);
});

test("没有任何禁用项时合并结果为 undefined", () => {
  assert.equal(mergeToolDisallowlist(undefined, []), undefined);
  assert.equal(mergeToolDisallowlist(), undefined);
});
