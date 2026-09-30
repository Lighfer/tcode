import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { disableSpellcheckOnSessionCreated } from "./desktopSpellcheckPolicy.js";

function createFakeSession() {
  const languageCalls: string[][] = [];
  const enabledCalls: boolean[] = [];
  return {
    languageCalls,
    enabledCalls,
    setSpellCheckerLanguages: (languages: string[]) => {
      languageCalls.push(languages);
    },
    setSpellCheckerEnabled: (enabled: boolean) => {
      enabledCalls.push(enabled);
    },
  };
}

test("每个新建的 Session 在创建时都清空词典语言并关闭拼写检查", () => {
  const app = new EventEmitter();
  disableSpellcheckOnSessionCreated(app);

  const sessions = [createFakeSession(), createFakeSession(), createFakeSession()];
  for (const created of sessions) {
    app.emit("session-created", created);
  }

  for (const created of sessions) {
    assert.deepEqual(created.languageCalls, [[]]);
    assert.deepEqual(created.enabledCalls, [false]);
  }
});

test("只订阅 session-created，不依赖创建之后的其他时机补设", () => {
  const app = new EventEmitter();
  disableSpellcheckOnSessionCreated(app);

  assert.deepEqual(app.eventNames(), ["session-created"]);
});

test("主进程入口在 app.whenReady() 之前注册监听", async () => {
  const source = await readFile(new URL("./index.ts", import.meta.url), "utf8");
  const registeredAt = source.indexOf("disableSpellcheckOnSessionCreated(app);");
  const readyAt = source.indexOf("app.whenReady()");

  assert.ok(registeredAt >= 0, "主进程入口没有注册拼写检查关闭监听");
  assert.ok(readyAt >= 0, "主进程入口没有找到 app.whenReady()");
  assert.ok(registeredAt < readyAt, "拼写检查关闭监听必须早于 app.whenReady()");
});
