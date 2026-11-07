import assert from "node:assert/strict";
import { test } from "node:test";

import { readWorkflowName } from "../src/ToolCallBlocks/renderers/createWorkflowInput.js";

test("内联脚本：读取模型给的 name 并去掉首尾空白", () => {
  assert.equal(readWorkflowName({ name: "  周报汇总  ", script: "export default {}" }), "周报汇总");
});

test("按名称运行已保存工作流且没有 name：展示名取保存名", () => {
  assert.equal(
    readWorkflowName({ saved: { name: "qa-args", args: { target: "Hub" } } }),
    "qa-args",
  );
});

test("模型显式给了 name：优先于保存名", () => {
  assert.equal(readWorkflowName({ name: "本次演示", saved: { name: "qa-args" } }), "本次演示");
});

test("name 与保存名都为空白或缺席：没有展示名，由界面使用兜底名", () => {
  assert.equal(readWorkflowName({ name: "  ", saved: { name: " " } }), undefined);
  assert.equal(readWorkflowName({ script: "export default {}" }), undefined);
  assert.equal(readWorkflowName(undefined), undefined);
});
