import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import type { BrowserWindow } from "electron";
import { PlatformChannels } from "@tcode/shared";
import { attachDesktopWindowChromeStateSync } from "./desktopWindowChromeStateSync.js";
import {
  attachLinuxWindowTransformState,
  createWindowTransformTracker,
  isWindowTransforming,
  WINDOW_TRANSFORM_SETTLE_MS,
} from "./desktopWindowTransform.js";

function createFakeWindow(): BrowserWindow {
  return new EventEmitter() as unknown as BrowserWindow;
}

function createManualTimers() {
  let nextId = 1;
  const pending = new Map<number, () => void>();
  return {
    setTimer: (callback: () => void) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, callback);
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (timer: ReturnType<typeof setTimeout>) => {
      pending.delete(timer as unknown as number);
    },
    fireAll: () => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback();
    },
    get size() {
      return pending.size;
    },
  };
}

function installFakeGlobalTimers() {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const pending = new Map<number, () => void>();
  let nextId = 1;
  globalThis.setTimeout = ((callback: () => void) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, callback);
    return id as unknown as ReturnType<typeof setTimeout>;
  }) as typeof globalThis.setTimeout;
  globalThis.clearTimeout = ((timer: ReturnType<typeof setTimeout>) => {
    pending.delete(timer as unknown as number);
  }) as typeof globalThis.clearTimeout;
  return {
    fireAll: () => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback();
    },
    restore: () => {
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    },
  };
}

test("变换跟踪器：首次 bump 进入 transforming，静止后收敛，重复 bump 重置计时", () => {
  const timers = createManualTimers();
  const changes: boolean[] = [];
  const tracker = createWindowTransformTracker((transforming) => changes.push(transforming), {
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  assert.equal(tracker.active, false);
  assert.equal(WINDOW_TRANSFORM_SETTLE_MS, 400);

  tracker.bump();
  assert.equal(tracker.active, true);
  assert.deepEqual(changes, [true]);
  assert.equal(timers.size, 1);

  tracker.bump();
  assert.equal(timers.size, 1, "重复事件应清理旧计时器后重新计时");
  assert.deepEqual(changes, [true], "持续变换期间不重复通知");

  timers.fireAll();
  assert.equal(tracker.active, false);
  assert.deepEqual(changes, [true, false]);
});

test("变换跟踪器：dispose 清理计时器、重置 active 并忽略后续事件", () => {
  const timers = createManualTimers();
  const changes: boolean[] = [];
  const tracker = createWindowTransformTracker((transforming) => changes.push(transforming), {
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  tracker.bump();
  tracker.dispose();
  assert.equal(tracker.active, false);
  assert.equal(timers.size, 0);

  timers.fireAll();
  tracker.bump();
  assert.deepEqual(changes, [true]);
});

test("attachLinuxWindowTransformState：move / resize 触发并按静止时间收敛，关闭后清理", () => {
  const fakeTimers = installFakeGlobalTimers();
  try {
    const win = createFakeWindow();
    const changes: boolean[] = [];
    attachLinuxWindowTransformState(win, (transforming) => changes.push(transforming), "linux");

    assert.equal(isWindowTransforming(win), false);
    win.emit("move");
    assert.equal(isWindowTransforming(win), true);
    assert.deepEqual(changes, [true]);

    win.emit("resize");
    assert.equal(isWindowTransforming(win), true);
    assert.deepEqual(changes, [true]);

    fakeTimers.fireAll();
    assert.equal(isWindowTransforming(win), false);
    assert.deepEqual(changes, [true, false]);

    win.emit("move");
    assert.equal(isWindowTransforming(win), true);
    win.emit("closed");
    assert.equal(isWindowTransforming(win), false, "窗口关闭后不应保留 transforming 状态");
    fakeTimers.fireAll();
    win.emit("resize");
    assert.deepEqual(changes, [true, false, true], "关闭后不再响应 move / resize");
  } finally {
    fakeTimers.restore();
  }
});

test("attachLinuxWindowTransformState：非 Linux 平台不挂载，重复挂载同一窗口不叠加监听", () => {
  const fakeTimers = installFakeGlobalTimers();
  try {
    const darwinWindow = createFakeWindow();
    const darwinChanges: boolean[] = [];
    attachLinuxWindowTransformState(
      darwinWindow,
      (transforming) => darwinChanges.push(transforming),
      "darwin",
    );
    darwinWindow.emit("move");
    assert.deepEqual(darwinChanges, []);
    assert.equal(isWindowTransforming(darwinWindow), false);

    const linuxWindow = createFakeWindow();
    const changes: boolean[] = [];
    attachLinuxWindowTransformState(
      linuxWindow,
      (transforming) => changes.push(transforming),
      "linux",
    );
    attachLinuxWindowTransformState(
      linuxWindow,
      (transforming) => changes.push(transforming),
      "linux",
    );
    linuxWindow.emit("move");
    assert.deepEqual(changes, [true], "同一窗口只应安装一个跟踪器");
  } finally {
    fakeTimers.restore();
  }
});

test("isWindowTransforming 对空窗口返回 false", () => {
  assert.equal(isWindowTransforming(null), false);
  assert.equal(isWindowTransforming(undefined), false);
});

test("desktopWindowChromeStateSync：最大化与 Linux 变换事件都把最新状态发送给 renderer", () => {
  const fakeTimers = installFakeGlobalTimers();
  try {
    const sent: Array<{ channel: string; state: Record<string, unknown> }> = [];
    let maximized = false;
    let destroyed = false;
    const win = Object.assign(createFakeWindow(), {
      webContents: {
        send: (channel: string, state: Record<string, unknown>) => {
          sent.push({ channel, state });
        },
      },
      isMaximized: () => maximized,
      isDestroyed: () => destroyed,
    }) as unknown as BrowserWindow;

    attachDesktopWindowChromeStateSync(win, "linux");
    win.emit("move");
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.channel, PlatformChannels.DesktopWindowChromeStateChanged);
    assert.equal(sent[0]?.state.isMaximized, false);
    assert.equal(sent[0]?.state.isTransforming, true);

    fakeTimers.fireAll();
    assert.equal(sent.length, 2);
    assert.equal(sent[1]?.state.isTransforming, false);

    maximized = true;
    win.emit("maximize");
    assert.equal(sent.length, 3);
    assert.equal(sent[2]?.state.isMaximized, true);
    assert.equal(sent[2]?.state.isTransforming, false);

    maximized = false;
    win.emit("unmaximize");
    assert.equal(sent.length, 4);
    assert.equal(sent[3]?.state.isMaximized, false);

    destroyed = true;
    win.emit("resize");
    assert.equal(sent.length, 4, "销毁窗口不再向 webContents 发送");
  } finally {
    fakeTimers.restore();
  }
});
