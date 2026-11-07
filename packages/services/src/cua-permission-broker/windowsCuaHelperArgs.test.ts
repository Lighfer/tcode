// 回归：Helper 的多会话光标覆盖层参数原先只对精确的 0.6.6 追加。0.6.7 这类后续修复版
// 按版本号精确比较会静默丢参数，光标覆盖层随之消失；旧 Helper 不认识该参数，又不能误传。
import assert from "node:assert/strict";
import { test } from "node:test";
import { helperArgsForPluginVersion } from "./windowsCuaDevRuntime.js";

test("0.6.6 及之后的版本追加光标覆盖层参数", () => {
  for (const version of ["0.6.6", "0.6.7", "0.6.10", "0.7.0", "1.0.0"]) {
    assert.deepEqual(helperArgsForPluginVersion(version), ["--ghost-cursor-overlay"], version);
  }
});

test("0.6.5 及更早的版本保持原参数", () => {
  for (const version of ["0.6.5", "0.6.4", "0.6.0", "0.5.9"]) {
    assert.equal(helperArgsForPluginVersion(version), undefined, version);
  }
});

test("预发布版本低于同号正式版，不是合法语义版本时不追加", () => {
  assert.equal(helperArgsForPluginVersion("0.6.6-beta.1"), undefined);
  assert.equal(helperArgsForPluginVersion("not-a-version"), undefined);
  assert.equal(helperArgsForPluginVersion(""), undefined);
});
