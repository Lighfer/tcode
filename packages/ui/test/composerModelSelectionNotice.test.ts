import assert from "node:assert/strict";
import test from "node:test";
import { resolveComposerModelSelectionNotice } from "../src/lib/composerModelSelectionNotice.js";

test("View 还没就绪时不提示", () => {
  assert.equal(resolveComposerModelSelectionNotice(null), null);
  assert.equal(resolveComposerModelSelectionNotice(undefined), null);
});

test("选型有效（View 没有 selectionIssue）时不提示", () => {
  assert.equal(resolveComposerModelSelectionNotice({}), null);
});

test("已选档位不再被模型支持时，提示档位已变更", () => {
  assert.equal(
    resolveComposerModelSelectionNotice({ selectionIssue: "reasoning-level-not-supported" }),
    "reasoning-level-changed",
  );
});

test("所选供应商或模型已经找不到时，提示模型已不可用", () => {
  assert.equal(
    resolveComposerModelSelectionNotice({ selectionIssue: "provider-not-found" }),
    "model-unavailable",
  );
  assert.equal(
    resolveComposerModelSelectionNotice({ selectionIssue: "model-not-found" }),
    "model-unavailable",
  );
});

test("草稿没有选择、账号连接不可用、切模后档位尚未补全都不提示", () => {
  for (const selectionIssue of [
    "selection-missing",
    "account-connection-unavailable",
    "reasoning-level-missing",
  ] as const) {
    assert.equal(resolveComposerModelSelectionNotice({ selectionIssue }), null, selectionIssue);
  }
});
