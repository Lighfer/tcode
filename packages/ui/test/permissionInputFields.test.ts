import assert from "node:assert/strict";
import test from "node:test";
import {
  PERMISSION_INPUT_FIELD_MAX_CHARS,
  summarizePermissionInput,
} from "../src/ToolCallBlocks/permissionInputFields.js";

test("补丁正文按原样保留换行，不转义成一行", () => {
  const patch = "*** Begin Patch\n*** Add File: a.txt\n+hello\n*** End Patch";

  const fields = summarizePermissionInput({ patch });

  assert.equal(fields.length, 1);
  assert.equal(fields[0]?.key, "patch");
  assert.equal(fields[0]?.value, patch);
  assert.equal(fields[0]?.multiline, true);
  assert.equal(fields[0]?.truncatedFrom, undefined);
});

test("非字符串参数按紧凑 JSON 展示，保持参数顺序", () => {
  const fields = summarizePermissionInput({
    prompt: "每天检查构建",
    schedule: { intervalMinutes: 5 },
    maxRuns: 3,
    durable: false,
  });

  assert.deepEqual(
    fields.map((field) => [field.key, field.value]),
    [
      ["prompt", "每天检查构建"],
      ["schedule", '{"intervalMinutes":5}'],
      ["maxRuns", "3"],
      ["durable", "false"],
    ],
  );
  assert.ok(fields.every((field) => field.multiline === false));
});

test("超长内容截断并记录原始长度", () => {
  const long = "a".repeat(PERMISSION_INPUT_FIELD_MAX_CHARS + 500);

  const [field] = summarizePermissionInput({ content: long });

  assert.equal(field?.value.length, PERMISSION_INPUT_FIELD_MAX_CHARS);
  assert.equal(field?.truncatedFrom, long.length);
});

test("入参本身是字符串时只有一个无名字段", () => {
  const fields = summarizePermissionInput("git status");

  assert.deepEqual(fields, [{ key: "", value: "git status", multiline: false }]);
});

test("没有入参时返回空列表，调用方据此不渲染内容", () => {
  assert.deepEqual(summarizePermissionInput(undefined), []);
  assert.deepEqual(summarizePermissionInput(null), []);
  assert.deepEqual(summarizePermissionInput({}), []);
});

test("值为 undefined 的参数被忽略，null 显示为 null", () => {
  const fields = summarizePermissionInput({ a: undefined, b: null });

  assert.deepEqual(
    fields.map((field) => [field.key, field.value]),
    [["b", "null"]],
  );
});
