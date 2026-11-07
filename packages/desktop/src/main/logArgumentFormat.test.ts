import assert from "node:assert/strict";
import test from "node:test";
import { formatLogArgument } from "./logArgumentFormat.js";

test("Error 参数写出 message 与 stack，而不是空对象", () => {
  const text = formatLogArgument(new Error("net::ERR_CONNECTION_REFUSED"));
  assert.notEqual(text, "{}");
  assert.match(text, /net::ERR_CONNECTION_REFUSED/u);
  assert.match(text, /Error/u);
});

test("嵌套在对象里的 Error 同样展开，并保留 code 等可枚举字段", () => {
  const failure = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), {
    code: "ECONNREFUSED",
  });
  const text = formatLogArgument({ phase: "check", error: failure });
  assert.match(text, /"phase":"check"/u);
  assert.match(text, /"message":"connect ECONNREFUSED 127\.0\.0\.1:1"/u);
  assert.match(text, /"code":"ECONNREFUSED"/u);
});

test("cause 原因链不丢失", () => {
  const root = new Error("socket closed");
  const wrapped = new Error("update check failed", { cause: root });
  const topLevel = formatLogArgument(wrapped);
  assert.match(topLevel, /update check failed/u);
  assert.match(topLevel, /Caused by: .*socket closed/su);

  const nested = formatLogArgument({ error: wrapped });
  assert.match(nested, /"cause":\{[^}]*"message":"socket closed"/u);
});

test("字符串原样输出，普通对象仍是 JSON", () => {
  assert.equal(formatLogArgument("[auto-update] 手动检查失败:"), "[auto-update] 手动检查失败:");
  assert.equal(formatLogArgument({ a: 1 }), '{"a":1}');
});

test("无法 JSON 化的参数不会抛错，且说明原因", () => {
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.match(formatLogArgument(circular), /^\[日志参数无法序列化: .+\]$/u);
  assert.match(formatLogArgument(10n), /^\[日志参数无法序列化: .+\]$/u);
  assert.equal(formatLogArgument(undefined), "undefined");
});
