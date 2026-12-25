import assert from "node:assert/strict";
import test from "node:test";
import {
  areSlashCommandsEquivalent,
  shouldSkipEmptyCatalogHydration,
} from "../src/lib/slashCommandsEquality.js";

test("slash 命令目录等价判断不因空目录或相同内容的新数组引用触发重复水合", () => {
  assert.equal(areSlashCommandsEquivalent([], []), true);
  assert.equal(
    areSlashCommandsEquivalent(
      [
        { name: "goal", description: "目标", source: "builtin" },
        { name: "custom", description: "自定义", inputHint: "参数", source: "custom" },
      ],
      [
        { name: "goal", description: "目标" },
        { name: "custom", description: "自定义", inputHint: "参数", source: "custom" },
      ],
    ),
    true,
    "旧协议缺省 source 等价于 builtin",
  );
  assert.equal(
    areSlashCommandsEquivalent(
      [{ name: "goal", description: "目标" }],
      [{ name: "goal", description: "新描述" }],
    ),
    false,
  );
  assert.equal(
    areSlashCommandsEquivalent(
      [{ name: "goal", description: "目标" }],
      [{ name: "goal", description: "目标", inputHint: "参数" }],
    ),
    false,
  );
  assert.equal(
    areSlashCommandsEquivalent(
      [{ name: "goal", description: "目标" }],
      [
        { name: "goal", description: "目标" },
        { name: "plan", description: "计划" },
      ],
    ),
    false,
  );
});

test("同一代空 slash 目录跳过重复水合，换代或目录非空后允许重新读取", () => {
  assert.equal(
    shouldSkipEmptyCatalogHydration({
      slashCommandCount: 0,
      catalogVersion: 3,
      emptyCatalogVersion: 3,
    }),
    true,
  );
  assert.equal(
    shouldSkipEmptyCatalogHydration({
      slashCommandCount: 0,
      catalogVersion: 4,
      emptyCatalogVersion: 3,
    }),
    false,
    "作废换代后空目录仍需重新读取",
  );
  assert.equal(
    shouldSkipEmptyCatalogHydration({
      slashCommandCount: 1,
      catalogVersion: 3,
      emptyCatalogVersion: 3,
    }),
    false,
    "目录非空时不得跳过",
  );
  assert.equal(
    shouldSkipEmptyCatalogHydration({
      slashCommandCount: 0,
      catalogVersion: 3,
      emptyCatalogVersion: null,
    }),
    false,
  );
});
