import assert from "node:assert/strict";
import test from "node:test";
import { resolveEffectiveShortcutBindings } from "../src/shortcuts/bindings.js";
import { shouldTerminalSkipAppShortcut } from "../src/terminal/terminalShortcutPassthrough.js";

const WINDOWS = { platform: "Win32", userAgent: "Windows" };

function keydown(init: Partial<KeyboardEvent> & { key: string }) {
  return {
    code: "",
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    ...init,
  };
}

test("Ctrl+K 是命令中心快捷键，终端不得再把它当作 ^K 写进输入行", () => {
  const bindings = resolveEffectiveShortcutBindings();

  assert.equal(
    shouldTerminalSkipAppShortcut(keydown({ key: "k", ctrlKey: true }), bindings, WINDOWS),
    true,
  );
});

test("长按应用快捷键的重复按键同样不进终端", () => {
  const bindings = resolveEffectiveShortcutBindings();

  assert.equal(
    shouldTerminalSkipAppShortcut(
      keydown({ key: "k", ctrlKey: true, repeat: true }),
      bindings,
      WINDOWS,
    ),
    true,
  );
});

test("Ctrl+J（打开或关闭终端）等其他窗口级快捷键同样不进终端", () => {
  const bindings = resolveEffectiveShortcutBindings();

  assert.equal(
    shouldTerminalSkipAppShortcut(keydown({ key: "j", ctrlKey: true }), bindings, WINDOWS),
    true,
  );
});

test("不是应用快捷键的组合键仍交给终端，如 Ctrl+C、Ctrl+R", () => {
  const bindings = resolveEffectiveShortcutBindings();

  assert.equal(
    shouldTerminalSkipAppShortcut(keydown({ key: "c", ctrlKey: true }), bindings, WINDOWS),
    false,
  );
  assert.equal(
    shouldTerminalSkipAppShortcut(keydown({ key: "r", ctrlKey: true }), bindings, WINDOWS),
    false,
  );
});

test("输入框作用域的发送、换行快捷键不属于应用级快捷键，终端照常接收", () => {
  const bindings = resolveEffectiveShortcutBindings({
    composerSend: ["CmdOrCtrl+Enter"],
    composerInsertNewline: ["CmdOrCtrl+Shift+Enter"],
  });

  assert.equal(
    shouldTerminalSkipAppShortcut(keydown({ key: "Enter", ctrlKey: true }), bindings, WINDOWS),
    false,
  );
  assert.equal(
    shouldTerminalSkipAppShortcut(
      keydown({ key: "Enter", ctrlKey: true, shiftKey: true }),
      bindings,
      WINDOWS,
    ),
    false,
  );
});

test("没有修饰键的普通输入永远交给终端，即使被用户绑成了裸键", () => {
  const bindings = resolveEffectiveShortcutBindings({ openCommandCenter: ["k"] });

  assert.equal(shouldTerminalSkipAppShortcut(keydown({ key: "k" }), bindings, WINDOWS), false);
});

test("用户把命令中心改绑后，旧的 Ctrl+K 重新交给终端", () => {
  const bindings = resolveEffectiveShortcutBindings({ openCommandCenter: ["CmdOrCtrl+Shift+p"] });

  assert.equal(
    shouldTerminalSkipAppShortcut(keydown({ key: "k", ctrlKey: true }), bindings, WINDOWS),
    false,
  );
  assert.equal(
    shouldTerminalSkipAppShortcut(
      keydown({ key: "p", ctrlKey: true, shiftKey: true }),
      bindings,
      WINDOWS,
    ),
    true,
  );
});
