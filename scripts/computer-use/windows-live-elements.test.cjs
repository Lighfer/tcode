const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createWindowsLiveElementGuard } = require("./windows-live-elements.cjs");

test("缓存对象仍存在时，按当前窗口树拒绝已移除元素且不按相同名称重新绑定", () => {
  const old = { ref: "rt:8:7-8-1", title: "相同名称" },
    replacement = { ref: "rt:8:7-8-2", title: "相同名称" };
  let elements = [old];
  const native = {
    captureApp: (pid, windowId) => ({ app: { pid }, window: { window_id: windowId }, elements }),
  };
  const guard = createWindowsLiveElementGuard(native);
  guard.remember(native.captureApp(8, 10));
  assert.equal(guard.findLive(old.ref), old);
  elements = [replacement];
  assert.equal(guard.findLive(old.ref), null);
  assert.equal(guard.findLive(replacement.ref), null);
});

test("树读取不能跨窗口或进程接受同一个引用", () => {
  const element = { ref: "rt:8:7-8-1" };
  let actualPid = 8,
    actualWindow = 10;
  const guard = createWindowsLiveElementGuard({
    captureApp: () => ({
      app: { pid: actualPid },
      window: { window_id: actualWindow },
      elements: [element],
    }),
  });
  guard.remember({ app: { pid: 8 }, window: { window_id: 10 }, elements: [element] });
  actualWindow = 11;
  assert.equal(guard.findLive(element.ref), null);
  actualWindow = 10;
  actualPid = 9;
  assert.equal(guard.findLive(element.ref), null);
});

test("当前树读取失败时不使用原生缓存兜底", () => {
  const element = { ref: "rt:8:7-8-1" };
  const guard = createWindowsLiveElementGuard({
    captureApp: () => {
      throw new Error("UIA 不可读");
    },
  });
  guard.remember({ app: { pid: 8 }, window: { window_id: 10 }, elements: [element] });
  assert.equal(guard.findLive(element.ref), null);
});
