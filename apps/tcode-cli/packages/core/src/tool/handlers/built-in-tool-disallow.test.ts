import assert from "node:assert/strict";
import { test } from "node:test";
import { registerBuiltInTools } from "./index.js";

function registeredToolNames(disallowedTools?: readonly string[]): Set<string> {
  const names = new Set<string>();
  registerBuiltInTools(
    { register: (entry) => names.add(entry.metadata.name) },
    { disallowedTools },
  );
  return names;
}

test("未列入禁用列表时联网工具正常注册", () => {
  const names = registeredToolNames();
  assert.equal(names.has("WebFetch"), true);
  assert.equal(names.has("WebSearch"), true);
});

test("禁用列表命中的联网工具不会注册，其余内置工具不受影响", () => {
  const names = registeredToolNames(["WebFetch", "WebSearch"]);
  assert.equal(names.has("WebFetch"), false);
  assert.equal(names.has("WebSearch"), false);
  assert.equal(names.has("Read"), true);
});

test("web_search 别名同样命中 WebSearch 的禁用规则", () => {
  const names = registeredToolNames(["web_search"]);
  assert.equal(names.has("WebSearch"), false);
  assert.equal(names.has("WebFetch"), true);
});
