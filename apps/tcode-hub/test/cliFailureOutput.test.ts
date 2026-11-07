import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { describeCliFailure } from "../src/cli/failureOutput.js";
import { runCliCommand } from "../src/cli/index.js";
import { createTestHub, type TestHub } from "./helpers.js";

// 回归：scenes import 校验失败时，命令行曾输出“[错误] 执行失败”加六行内部调用堆栈，
// 管理员要的只是“调度必须为可视化的五段 cron”这一句原因。
const INVALID_CRON_SCENES = [
  {
    namespace: "desktop",
    scene: "scheduled-task",
    options: {
      prompts: {
        items: [
          {
            id: "morning",
            labels: { cn: "晨报" },
            contents: { cn: "总结昨天的变更" },
            defaults: { cronExpr: ["daily"] },
          },
        ],
      },
      cronExpr: {
        items: [
          {
            id: "daily",
            labels: { cn: "每天" },
            contents: { cn: "0 0 9 * * *", en: "0 0 9 * * *" },
          },
        ],
      },
    },
  },
];

describe("命令行失败输出", () => {
  it("默认只输出一行原因，不带调用堆栈", () => {
    const error = new Error("调度必须为可视化的五段 cron");

    const output = describeCliFailure(error, false);

    assert.equal(output, "[错误] 执行失败：调度必须为可视化的五段 cron");
    assert.ok(!output.includes("\n"));
    assert.ok(!output.includes("    at "));
  });

  it("设置调试开关后在原因之后追加调用堆栈", () => {
    const error = new Error("内部状态不一致");

    const output = describeCliFailure(error, true);

    const [firstLine, ...rest] = output.split("\n");
    assert.equal(firstLine, "[错误] 执行失败：内部状态不一致");
    assert.ok(rest.join("\n").includes("    at "), "调试输出应包含堆栈帧");
  });

  it("没有堆栈信息时调试输出也只有原因", () => {
    const error = new Error("内部状态不一致");
    error.stack = undefined;

    assert.equal(describeCliFailure(error, true), "[错误] 执行失败：内部状态不一致");
  });

  it("原因为空时退回错误类型名，避免输出空白原因", () => {
    class EmptyReasonError extends Error {
      override name = "EmptyReasonError";
    }

    assert.equal(
      describeCliFailure(new EmptyReasonError(""), false),
      "[错误] 执行失败：EmptyReasonError",
    );
  });

  it("抛出非 Error 值时按文本输出", () => {
    assert.equal(describeCliFailure("磁盘已满", false), "[错误] 执行失败：磁盘已满");
  });
});

describe("scenes import 校验失败", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("拒绝六段 cron，场景数据保持原样，输出只有一行原因", async () => {
    const incoming = join(testHub.root, "incoming");
    await mkdir(incoming, { recursive: true });
    const file = join(incoming, "scenes-invalid-cron.json");
    await writeFile(file, JSON.stringify(INVALID_CRON_SCENES), "utf8");

    let failure: unknown;
    try {
      await runCliCommand("scenes", ["import", file], testHub.hub);
    } catch (error) {
      failure = error;
    }

    assert.ok(failure instanceof Error, "六段 cron 必须被拒绝");
    const output = describeCliFailure(failure, false);
    assert.ok(output.includes("五段 cron"), output);
    assert.ok(!output.includes("\n"), output);
    assert.equal(testHub.hub.scenes.list().length, 0);
  });
});
