import assert from "node:assert/strict";
import test from "node:test";
import { workflowTaskSubject } from "./workflow-task-subject.js";

const TASK_ID = "dwfrun-00b0f0dd-6469-4085-a29c-292cc2d3a397";

test("按名称运行已保存工作流且没有 name：题名取保存名，不落到运行编号", () => {
  const subject = workflowTaskSubject(
    { input: { saved: { name: "qa-args", args: { target: "Hub" } } } },
    TASK_ID,
    undefined,
    undefined,
  );

  assert.equal(subject, "qa-args");
});

test("模型显式给了 name：优先于保存名", () => {
  const subject = workflowTaskSubject(
    { input: { name: "本次演示", saved: { name: "qa-args" } } },
    TASK_ID,
    undefined,
    undefined,
  );

  assert.equal(subject, "本次演示");
});

test("保存名只有空白：视同缺席，继续往后取", () => {
  const subject = workflowTaskSubject(
    { input: { saved: { name: "   " }, scriptPath: ".tcode/workflow-drafts/demo.dwf.ts" } },
    TASK_ID,
    undefined,
    undefined,
  );

  assert.equal(subject, ".tcode/workflow-drafts/demo.dwf.ts");
});

test("兜底链顺序：description、快照、输出、入参 name 依次生效", () => {
  const input = { description: "来自描述", name: "来自入参" };

  assert.equal(
    workflowTaskSubject({ input }, TASK_ID, { description: "来自快照" }, { name: "来自输出" }),
    "来自描述",
  );
  assert.equal(
    workflowTaskSubject(
      { input: { name: "来自入参" } },
      TASK_ID,
      { name: "来自快照名" },
      { name: "来自输出" },
    ),
    "来自快照名",
  );
  assert.equal(
    workflowTaskSubject({ input: { name: "来自入参" } }, TASK_ID, undefined, { name: "来自输出" }),
    "来自输出",
  );
  assert.equal(
    workflowTaskSubject({ input: { name: "来自入参" } }, TASK_ID, undefined, undefined),
    "来自入参",
  );
});

test("什么名字都取不到：落到运行编号作为最后兜底", () => {
  assert.equal(
    workflowTaskSubject({ input: { script: "export default {}" } }, TASK_ID, undefined, undefined),
    TASK_ID,
  );
  assert.equal(workflowTaskSubject({ input: undefined }, TASK_ID, undefined, undefined), TASK_ID);
});
