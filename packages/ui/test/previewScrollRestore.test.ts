import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SCROLL_RESTORE_WINDOW_MS,
  captureScrollTarget,
  restoreScrollTarget,
  type ScrollRestoreResult,
  type ScrollRestoreScheduler,
} from "../src/lib/previewScrollRestore.js";

/** 模拟浏览器对 scrollTop/scrollLeft 的夹取：设置值超出可滚动范围时落在边界，内容变矮时读取值同步回落。 */
class FakeScrollElement {
  scrollHeight: number;
  clientHeight: number;
  scrollWidth: number;
  clientWidth: number;

  private top = 0;
  private left = 0;
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(size: {
    scrollHeight: number;
    clientHeight: number;
    scrollWidth?: number;
    clientWidth?: number;
  }) {
    this.scrollHeight = size.scrollHeight;
    this.clientHeight = size.clientHeight;
    this.scrollWidth = size.scrollWidth ?? size.clientWidth ?? 400;
    this.clientWidth = size.clientWidth ?? 400;
  }

  get scrollTop(): number {
    // 内容变矮后浏览器会把已保存的位置改小，内容再长回来也不会自动恢复。
    this.top = Math.min(this.top, Math.max(0, this.scrollHeight - this.clientHeight));
    return this.top;
  }

  set scrollTop(value: number) {
    this.top = Math.min(Math.max(0, value), Math.max(0, this.scrollHeight - this.clientHeight));
  }

  get scrollLeft(): number {
    this.left = Math.min(this.left, Math.max(0, this.scrollWidth - this.clientWidth));
    return this.left;
  }

  set scrollLeft(value: number) {
    this.left = Math.min(Math.max(0, value), Math.max(0, this.scrollWidth - this.clientWidth));
  }

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string): void {
    // Set 在遍历中删除自身是安全的：已删除且尚未访问的项不会再被访问。
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }

  listenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) {
      count += set.size;
    }
    return count;
  }
}

/** 手动推进的帧调度器，让“每帧重新应用”的行为可以逐帧断言。 */
class ManualScheduler implements ScrollRestoreScheduler {
  private time = 0;
  private nextHandle = 1;
  private frames = new Map<number, () => void>();

  requestFrame(callback: () => void): number {
    const handle = this.nextHandle++;
    this.frames.set(handle, callback);
    return handle;
  }

  cancelFrame(handle: number): void {
    this.frames.delete(handle);
  }

  now(): number {
    return this.time;
  }

  get pendingFrames(): number {
    return this.frames.size;
  }

  /** 推进一帧：时间前进 frameMs，再执行此刻已排队的回调。 */
  tick(frameMs = 16): void {
    this.time += frameMs;
    const batch = [...this.frames.values()];
    this.frames.clear();
    for (const callback of batch) {
      callback();
    }
  }

  /** 一直推进到没有排队的帧，返回推进的帧数；上限用于防止实现出错时死循环。 */
  drain(frameMs = 16, maxTicks = 1_000): number {
    let ticks = 0;
    while (this.pendingFrames > 0) {
      if (ticks >= maxTicks) {
        throw new Error(`恢复滚动位置超过 ${maxTicks} 帧仍未结束`);
      }
      this.tick(frameMs);
      ticks += 1;
    }
    return ticks;
  }
}

function recordResults() {
  const results: ScrollRestoreResult[] = [];
  return { results, onSettled: (result: ScrollRestoreResult) => results.push(result) };
}

test("抓取滚动位置：没有容器、位置在原点时没有可恢复的内容", () => {
  assert.equal(captureScrollTarget(null), null);
  assert.equal(
    captureScrollTarget(new FakeScrollElement({ scrollHeight: 2_000, clientHeight: 500 })),
    null,
  );
});

test("抓取滚动位置：同时记录纵向和横向", () => {
  const element = new FakeScrollElement({
    scrollHeight: 2_000,
    clientHeight: 500,
    scrollWidth: 1_200,
    clientWidth: 400,
  });
  element.scrollTop = 640;
  element.scrollLeft = 120;

  assert.deepEqual(captureScrollTarget(element), { top: 640, left: 120 });
});

test("恢复滚动位置：内容已经够高时立即应用，不等下一帧", () => {
  const element = new FakeScrollElement({ scrollHeight: 4_000, clientHeight: 500 });
  const scheduler = new ManualScheduler();

  restoreScrollTarget(element, { top: 1_234, left: 0 }, { scheduler });

  assert.equal(element.scrollTop, 1_234);
});

test("恢复滚动位置：内容稍后才长高时，在高度到位的那一帧恢复", () => {
  const element = new FakeScrollElement({ scrollHeight: 500, clientHeight: 500 });
  const scheduler = new ManualScheduler();
  const { results, onSettled } = recordResults();

  restoreScrollTarget(element, { top: 900, left: 0 }, { scheduler, onSettled });

  assert.equal(element.scrollTop, 0, "内容还没长高时只能夹在顶部");

  element.scrollHeight = 3_000;
  scheduler.tick();

  assert.equal(element.scrollTop, 900);

  scheduler.drain();

  assert.equal(element.scrollTop, 900);
  assert.deepEqual(results, ["restored"]);
});

test("恢复滚动位置：窗口内内容先塌缩再长回来，位置每帧被重新应用", () => {
  const element = new FakeScrollElement({ scrollHeight: 4_000, clientHeight: 500 });
  const scheduler = new ManualScheduler();

  restoreScrollTarget(element, { top: 2_000, left: 0 }, { scheduler });
  assert.equal(element.scrollTop, 2_000);

  element.scrollHeight = 500;
  assert.equal(element.scrollTop, 0, "内容塌缩后浏览器把位置夹回顶部");

  scheduler.tick();
  element.scrollHeight = 4_000;
  scheduler.tick();

  assert.equal(element.scrollTop, 2_000);
});

test("恢复滚动位置：新内容比目标位置矮时停在底部，结果标为 clamped", () => {
  const element = new FakeScrollElement({ scrollHeight: 1_000, clientHeight: 500 });
  const scheduler = new ManualScheduler();
  const { results, onSettled } = recordResults();

  restoreScrollTarget(element, { top: 3_000, left: 0 }, { scheduler, onSettled });
  scheduler.drain();

  assert.equal(element.scrollTop, 500);
  assert.deepEqual(results, ["clamped"]);
});

test("恢复滚动位置：横向位置一并恢复", () => {
  const element = new FakeScrollElement({
    scrollHeight: 4_000,
    clientHeight: 500,
    scrollWidth: 2_000,
    clientWidth: 400,
  });
  const scheduler = new ManualScheduler();

  restoreScrollTarget(element, { top: 700, left: 300 }, { scheduler });

  assert.equal(element.scrollTop, 700);
  assert.equal(element.scrollLeft, 300);
});

test("恢复滚动位置：窗口时长到了就结束，并移除所有监听", () => {
  const element = new FakeScrollElement({ scrollHeight: 4_000, clientHeight: 500 });
  const scheduler = new ManualScheduler();
  const { results, onSettled } = recordResults();

  restoreScrollTarget(element, { top: 800, left: 0 }, { scheduler, onSettled });
  assert.ok(element.listenerCount() > 0, "恢复期间要监听用户输入");

  const ticks = scheduler.drain(16);

  assert.ok(
    ticks * 16 >= SCROLL_RESTORE_WINDOW_MS - 16 && ticks * 16 <= SCROLL_RESTORE_WINDOW_MS + 16,
    `恢复窗口应约为 ${SCROLL_RESTORE_WINDOW_MS} 毫秒，实际推进 ${ticks * 16} 毫秒`,
  );
  assert.equal(element.listenerCount(), 0);
  assert.equal(scheduler.pendingFrames, 0);
  assert.deepEqual(results, ["restored"]);
});

for (const inputType of ["wheel", "touchstart", "pointerdown", "keydown"]) {
  test(`恢复滚动位置：用户在窗口内触发 ${inputType} 立即放弃，之后不再改动位置`, () => {
    const element = new FakeScrollElement({ scrollHeight: 4_000, clientHeight: 500 });
    const scheduler = new ManualScheduler();
    const { results, onSettled } = recordResults();

    restoreScrollTarget(element, { top: 1_000, left: 0 }, { scheduler, onSettled });
    scheduler.tick();

    element.emit(inputType);
    element.scrollTop = 1_400;
    scheduler.tick();
    scheduler.tick();

    assert.equal(element.scrollTop, 1_400, "用户滚动后的位置不能被拉回");
    assert.deepEqual(results, ["cancelled"]);
    assert.equal(element.listenerCount(), 0);
    assert.equal(scheduler.pendingFrames, 0);
  });
}

test("恢复滚动位置：返回的取消函数可以提前结束，重复调用只通知一次", () => {
  const element = new FakeScrollElement({ scrollHeight: 4_000, clientHeight: 500 });
  const scheduler = new ManualScheduler();
  const { results, onSettled } = recordResults();

  const cancel = restoreScrollTarget(element, { top: 1_000, left: 0 }, { scheduler, onSettled });
  cancel();
  cancel();
  element.scrollTop = 50;
  scheduler.tick();

  assert.equal(element.scrollTop, 50);
  assert.deepEqual(results, ["cancelled"]);
  assert.equal(element.listenerCount(), 0);
  assert.equal(scheduler.pendingFrames, 0);
});
