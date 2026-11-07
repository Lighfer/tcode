import assert from "node:assert/strict";
import { test } from "node:test";

import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { resolveSaveWorkflowTitleId } from "../src/ToolCallBlocks/renderers/save-workflow.js";

test("项目作用域新建保存沿用“保存到项目里”的问句", () => {
  assert.equal(
    resolveSaveWorkflowTitleId({ overwrite: false, scope: "project" }),
    "chat.permission.workflow.save.title",
  );
  assert.equal(
    resolveSaveWorkflowTitleId({ overwrite: false, scope: undefined }),
    "chat.permission.workflow.save.title",
  );
});

test("全局作用域新建保存不能再写成保存到项目里，标题与落点一致", () => {
  assert.equal(
    resolveSaveWorkflowTitleId({ overwrite: false, scope: "global" }),
    "chat.permission.workflow.save.globalTitle",
  );
});

test("覆盖同名工作流是独立问句，与作用域无关", () => {
  assert.equal(
    resolveSaveWorkflowTitleId({ overwrite: true, scope: "global" }),
    "chat.permission.workflow.save.overwriteTitle",
  );
  assert.equal(
    resolveSaveWorkflowTitleId({ overwrite: true, scope: "project" }),
    "chat.permission.workflow.save.overwriteTitle",
  );
});

test("标题用到的文案键在中英文里都存在，且全局标题不提“项目”", () => {
  const ids = [
    "chat.permission.workflow.save.title",
    "chat.permission.workflow.save.globalTitle",
    "chat.permission.workflow.save.overwriteTitle",
  ] as const;

  for (const id of ids) {
    assert.ok((zhCN as Record<string, string>)[id], `zh-CN 缺少 ${id}`);
    assert.ok((enUS as Record<string, string>)[id], `en-US 缺少 ${id}`);
  }
  assert.equal(
    (zhCN as Record<string, string>)["chat.permission.workflow.save.globalTitle"]!.includes("项目"),
    false,
  );
});
