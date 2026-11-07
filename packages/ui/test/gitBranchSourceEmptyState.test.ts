import assert from "node:assert/strict";
import { test } from "node:test";

import { isBranchSourceWithoutBase } from "../src/GitPane/helpers.js";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

test("全部分支更改来源在没有上游分支时没有比较基准", () => {
  assert.equal(isBranchSourceWithoutBase("branch", null), true);
  assert.equal(isBranchSourceWithoutBase("branch", ""), true);
});

test("有上游分支时有比较基准，空状态沿用通用说明", () => {
  assert.equal(isBranchSourceWithoutBase("branch", "origin/main"), false);
});

test("其他来源不受上游分支影响", () => {
  for (const sourceId of ["unstaged", "staged", "last-turn"] as const) {
    assert.equal(isBranchSourceWithoutBase(sourceId, null), false, sourceId);
  }
});

test("无上游分支的空状态在中英文下都有标题和说明", () => {
  for (const locale of [zhCN, enUS]) {
    assert.ok(locale["git.empty.noUpstreamTitle"]?.trim());
    assert.ok(locale["git.empty.noUpstreamDescription"]?.trim());
  }
});
