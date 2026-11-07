const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");

const source = readFileSync(`${__dirname}/native/WindowsAutomationBridge.cs`, "utf8");

// 后台窗口里的文本选择不能抢走用户当前窗口。UI Automation 的 SetFocus 会激活并置前目标顶层窗口，
// 所以桥接源码里每一处 SetFocus 都必须由“目标窗口已在前台”的判断保护。
// 这是源码层面的回归守卫；真实行为用真实记事本的前后台探针验证，记录在运行目录。
test("桥接源码里每处 SetFocus 都只在目标窗口已在前台时调用", () => {
  const calls = source.split("\n").filter((line) => /\.SetFocus\(\)/u.test(line));

  assert.ok(calls.length > 0, "桥接源码不再调用 SetFocus，请同步更新本守卫");
  for (const line of calls) {
    assert.match(
      line,
      /if\s*\(\s*IsForegroundWindow\(window\)\s*\)\s*element\.SetFocus\(\)/u,
      `未受前台判断保护的 SetFocus：${line.trim()}`,
    );
  }
});

test("前台判断按所属窗口比较，弹出对话框与子窗口视为目标窗口在前台", () => {
  assert.match(source, /static bool IsForegroundWindow\(IntPtr window\)/u);
  assert.match(source, /GA_ROOTOWNER\s*=\s*3/u);
  assert.match(
    source,
    /GetAncestor\(foreground,GA_ROOTOWNER\)==GetAncestor\(window,GA_ROOTOWNER\)/u,
  );
});
