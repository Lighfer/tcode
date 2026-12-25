import assert from "node:assert/strict";
import { test } from "node:test";
import { packageComputerUsePlugin } from "./package-plugin.mjs";

// 版本校验发生在任何文件写入之前，输出目录在这些用例中不会被创建。
const NOT_WRITTEN_OUTPUT = ".agent-runtime/tests/computer-use/package-plugin-not-written";

test("已固定为分发基线的版本不能重建替换，错误信息带版本号与受保护列表", async () => {
  for (const version of ["0.6.4", "0.6.5", "0.6.6", "0.6.7", "0.6.8"]) {
    await assert.rejects(
      packageComputerUsePlugin({ output: NOT_WRITTEN_OUTPUT, version }),
      (error) => {
        assert.ok(
          error.message.includes(`${version} 已发布或已固定为分发基线`),
          `缺少版本号 ${version}：${error.message}`,
        );
        assert.ok(error.message.includes("0.6.7"), `缺少受保护列表：${error.message}`);
        assert.ok(error.message.includes("0.6.8"), `缺少受保护列表：${error.message}`);
        return true;
      },
    );
  }
});

test("没有提供版本号或格式不是三段式时直接拒绝，错误信息带当前值", async () => {
  await assert.rejects(packageComputerUsePlugin({ output: NOT_WRITTEN_OUTPUT }), /当前值：未提供/u);
  await assert.rejects(
    packageComputerUsePlugin({ output: NOT_WRITTEN_OUTPUT, version: "0.6" }),
    /当前值：0\.6/u,
  );
});
