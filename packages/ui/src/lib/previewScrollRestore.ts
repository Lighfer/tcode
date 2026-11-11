/**
 * 预览刷新后的滚动位置恢复。规则见 previewPaneRefresh.spec.md 的“滚动位置策略”。
 *
 * 代码视图的新内容在提交后还要异步渲染，高度要几帧才增长到位；一次性设置 scrollTop 会被
 * 浏览器夹回顶部。所以恢复在窗口内每帧重新应用目标位置，用户一旦自己滚动就立即放弃。
 */

/** 恢复窗口时长：覆盖代码视图异步渲染到位所需的时间，超过后不再干预。 */
export const SCROLL_RESTORE_WINDOW_MS = 1_500;

/** 判定位置已到位的像素容差：缩放与高分屏下 scrollTop 可能是小数。 */
const SCROLL_POSITION_TOLERANCE_PX = 1;

/** 这些输入代表用户在自己控制滚动，恢复必须让位。 */
const USER_SCROLL_INPUT_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

export interface ScrollTarget {
  top: number;
  left: number;
}

/**
 * - restored：窗口结束时位置已到位。
 * - clamped：窗口结束时新内容仍不够高或不够宽，位置停在可滚动范围的边界。
 * - cancelled：用户操作或调用方取消。
 */
export type ScrollRestoreResult = "restored" | "clamped" | "cancelled";

export interface ScrollRestoreScheduler {
  requestFrame(callback: () => void): number;
  cancelFrame(handle: number): void;
  now(): number;
}

interface RestorableScrollElement {
  scrollTop: number;
  scrollLeft: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  addEventListener(type: string, listener: () => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: string, listener: () => void): void;
}

interface RestoreScrollOptions {
  /** 恢复窗口时长，默认 SCROLL_RESTORE_WINDOW_MS。 */
  windowMs?: number;
  /** 帧调度器，默认使用浏览器的 requestAnimationFrame；测试注入手动调度器。 */
  scheduler?: ScrollRestoreScheduler;
  /** 恢复结束（含取消）时调用一次。 */
  onSettled?: (result: ScrollRestoreResult) => void;
}

const browserScheduler: ScrollRestoreScheduler = {
  requestFrame: (callback) => requestAnimationFrame(() => callback()),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
  now: () => performance.now(),
};

/** 记录滚动容器当前位置；没有容器或位置在原点时没有可恢复的内容，返回 null。 */
export function captureScrollTarget(
  element: Pick<RestorableScrollElement, "scrollTop" | "scrollLeft"> | null,
): ScrollTarget | null {
  if (!element) {
    return null;
  }
  if (element.scrollTop <= 0 && element.scrollLeft <= 0) {
    return null;
  }
  return { top: element.scrollTop, left: element.scrollLeft };
}

/**
 * 把滚动容器恢复到目标位置：立即应用一次，之后在窗口内每帧重新应用。
 * 目标超过新内容的可滚动范围时停在边界。返回取消函数；取消和重复取消都是安全的。
 */
export function restoreScrollTarget(
  element: RestorableScrollElement,
  target: ScrollTarget,
  options: RestoreScrollOptions = {},
): () => void {
  const scheduler = options.scheduler ?? browserScheduler;
  const windowMs = options.windowMs ?? SCROLL_RESTORE_WINDOW_MS;
  const startedAt = scheduler.now();
  let frameHandle: number | null = null;
  let finished = false;

  function finish(result: ScrollRestoreResult): void {
    if (finished) {
      return;
    }
    finished = true;
    if (frameHandle !== null) {
      scheduler.cancelFrame(frameHandle);
      frameHandle = null;
    }
    for (const type of USER_SCROLL_INPUT_EVENTS) {
      element.removeEventListener(type, handleUserInput);
    }
    options.onSettled?.(result);
  }

  function handleUserInput(): void {
    finish("cancelled");
  }

  /** 把位置夹到当前可滚动范围后应用；返回目标位置是否已经原样到位。 */
  function apply(): boolean {
    const maxTop = Math.max(0, element.scrollHeight - element.clientHeight);
    const maxLeft = Math.max(0, element.scrollWidth - element.clientWidth);
    const wantedTop = Math.min(target.top, maxTop);
    const wantedLeft = Math.min(target.left, maxLeft);

    if (Math.abs(element.scrollTop - wantedTop) >= SCROLL_POSITION_TOLERANCE_PX) {
      element.scrollTop = wantedTop;
    }
    if (Math.abs(element.scrollLeft - wantedLeft) >= SCROLL_POSITION_TOLERANCE_PX) {
      element.scrollLeft = wantedLeft;
    }

    return (
      Math.abs(element.scrollTop - target.top) < SCROLL_POSITION_TOLERANCE_PX &&
      Math.abs(element.scrollLeft - target.left) < SCROLL_POSITION_TOLERANCE_PX
    );
  }

  function step(): void {
    frameHandle = null;
    if (finished) {
      return;
    }

    const reached = apply();
    if (scheduler.now() - startedAt >= windowMs) {
      finish(reached ? "restored" : "clamped");
      return;
    }
    frameHandle = scheduler.requestFrame(step);
  }

  for (const type of USER_SCROLL_INPUT_EVENTS) {
    element.addEventListener(type, handleUserInput, { passive: true });
  }
  // 先同步应用一次：在布局副作用里完成，用户看不到先回到顶部再跳回来的一帧。
  step();

  return () => finish("cancelled");
}
