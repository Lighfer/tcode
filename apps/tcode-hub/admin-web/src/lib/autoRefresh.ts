interface AutoRefreshState {
  /** 页面是否被隐藏（切到其他标签页或窗口最小化）。 */
  hidden: boolean;
  /** 这份数据的上一次请求是否仍在进行。 */
  busy: boolean;
}

/**
 * 自动刷新闸门，决定定时器到点或页面重新可见时是否真的发起请求。
 * 一份数据一个闸门，只在浏览器主线程里使用，不需要加锁。
 */
interface AutoRefreshGate {
  /** 定时器到点：返回 true 表示应当发起刷新。 */
  tick(state: AutoRefreshState): boolean;
  /** 页面重新可见：返回 true 表示应当补一次隐藏期间错过的刷新。 */
  becameVisible(state: Pick<AutoRefreshState, "busy">): boolean;
}

/**
 * 创建自动刷新闸门。
 *
 * 页面隐藏时不发起请求，后台标签页因此不占用 Hub；上一次请求还没返回时跳过这一轮，
 * Hub 响应变慢时请求不会按固定间隔叠加。隐藏期间错过的刷新只在重新可见时补一次；
 * 因为请求在途而跳过的轮次不算错过，该请求返回时数据已经是最新的。
 */
export function createAutoRefreshGate(): AutoRefreshGate {
  let missedWhileHidden = false;

  return {
    tick({ hidden, busy }) {
      if (hidden) {
        missedWhileHidden = true;
        return false;
      }
      return !busy;
    },

    becameVisible({ busy }) {
      const due = missedWhileHidden && !busy;
      missedWhileHidden = false;
      return due;
    },
  };
}
