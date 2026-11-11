import { useSyncExternalStore } from "react";
import { api } from "../api/endpoints.js";
import { createAutoRefreshGate } from "../lib/autoRefresh.js";

interface IpUsersSnapshot {
  /** 人员标签是否可用；不可用时只影响标签，IP 与其他功能照常。 */
  readonly available: boolean;
  readonly users: Readonly<Record<string, readonly string[]>>;
}

const POLL_INTERVAL_MS = 10_000;
const INITIAL_SNAPSHOT: IpUsersSnapshot = { available: true, users: {} };
const UNAVAILABLE_SNAPSHOT: IpUsersSnapshot = { available: false, users: {} };

let snapshot = INITIAL_SNAPSHOT;
let timer: ReturnType<typeof setInterval> | undefined;
/** 上一次读取是否还没返回；定时读取据此跳过，避免 Hub 变慢时叠加请求。 */
let refreshing = false;
const gate = createAutoRefreshGate();
const listeners = new Set<() => void>();

function publish(next: IpUsersSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

/** 立即重新读取人员标签，供页面的刷新按钮使用。 */
export async function refreshIpUsers(): Promise<void> {
  refreshing = true;
  try {
    const result = await api.ipUsers();
    publish(result.available ? { available: true, users: result.users } : UNAVAILABLE_SNAPSHOT);
  } catch {
    publish(UNAVAILABLE_SNAPSHOT);
  } finally {
    refreshing = false;
  }
}

/** 定时读取：页面隐藏或上一次读取未返回时跳过，规则见 `createAutoRefreshGate`。 */
function pollIpUsers(): void {
  if (gate.tick({ hidden: document.hidden, busy: refreshing })) void refreshIpUsers();
}

function onVisibilityChange(): void {
  if (!document.hidden && gate.becameVisible({ busy: refreshing })) void refreshIpUsers();
}

/** 第一个订阅者出现时开始轮询，最后一个退出时停止：只在显示 IP 的页面存活期间读取。 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refreshIpUsers();
    timer = setInterval(pollIpUsers, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  };
}

/** IP 到使用人名的映射，所有调用方共用同一份轮询。 */
export function useIpUsers(): IpUsersSnapshot {
  // 服务端渲染没有订阅，直接读当前快照；管理页本身只在浏览器里渲染，这个参数用于在 Node 里测试组件的渲染结果。
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot,
  );
}
