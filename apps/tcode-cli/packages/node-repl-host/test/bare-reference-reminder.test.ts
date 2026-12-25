import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BARE_HANDLE_NAMES, toMcpRunResult } from "../src/result.js";
import {
  BARE_REFERENCE_REMINDER,
  JS_TOOL_DESCRIPTION,
  NODE_REPL_SERVER_VERSION,
} from "../src/tool-contract.js";

function resultText(run: Parameters<typeof toMcpRunResult>[0]): string {
  const result = toMcpRunResult(run);
  return result.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

function runWithError(name: string, message: string): Parameters<typeof toMcpRunResult>[0] {
  return {
    error: { name, message },
    logs: "",
    result: "",
  } as never;
}

function captureRuntimeError(body: string): Error {
  try {
    Function(body)();
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error("expected runtime error");
}

test("未声明 agent/tab/browser/app 句柄的 ReferenceError 各追加一次提醒", () => {
  assert.deepEqual([...BARE_HANDLE_NAMES].sort(), ["agent", "app", "browser", "tab"]);
  for (const handle of ["agent", "tab", "browser", "app"]) {
    const message = `${handle} is not defined`;
    const text = resultText(runWithError("ReferenceError", message));
    assert.equal(text, `${message}\n${BARE_REFERENCE_REMINDER}`);
    assert.equal(text.split(BARE_REFERENCE_REMINDER).length - 1, 1);
  }
});

test("真实 V8 未声明句柄错误触发提醒，真实 TypeError 不触发", () => {
  for (const [body, handle] of [
    ['return agent.browsers.getForUrl("https://example.com/");', "agent"],
    ["return tab.screenshot();", "tab"],
    ["return browser.tabs.list();", "browser"],
    ["return app.getAXState();", "app"],
  ] as const) {
    const error = captureRuntimeError(body);
    assert.equal(error.name, "ReferenceError");
    assert.equal(error.message, `${handle} is not defined`);
    assert.equal(
      resultText(runWithError(error.name, error.message)),
      `${error.message}\n${BARE_REFERENCE_REMINDER}`,
    );
  }

  const typeError = captureRuntimeError("const agent = undefined; return agent.browsers;");
  assert.equal(typeError.name, "TypeError");
  assert.equal(
    resultText(runWithError(typeError.name, typeError.message)).includes(BARE_REFERENCE_REMINDER),
    false,
  );
});

test("TypeError、其他未定义变量、非精确消息与成功结果不追加提醒", () => {
  const cases: Array<Parameters<typeof toMcpRunResult>[0]> = [
    runWithError("TypeError", "Cannot read properties of undefined (reading 'browsers')"),
    runWithError("ReferenceError", "myHelper is not defined"),
    runWithError("ReferenceError", "agent is not defined in this scope"),
    { result: "agent", logs: "" } as never,
  ];
  for (const run of cases) {
    assert.equal(resultText(run).includes(BARE_REFERENCE_REMINDER), false);
  }
});

test("工具描述声明绑定不跨调用，宿主握手与插件清单版本同步为 0.7.2", () => {
  assert.equal(NODE_REPL_SERVER_VERSION, "0.7.2");
  assert.match(JS_TOOL_DESCRIPTION, /Bindings do not carry over between `js` calls/u);
  assert.match(BARE_REFERENCE_REMINDER, /Nothing carries over between `js` calls/u);
  const packageJson = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version: string };
  const pluginJson = JSON.parse(
    readFileSync(new URL("../.tcode-plugin/plugin.json", import.meta.url), "utf8"),
  ) as { version: string };
  assert.equal(packageJson.version, NODE_REPL_SERVER_VERSION);
  assert.equal(pluginJson.version, NODE_REPL_SERVER_VERSION);
});
