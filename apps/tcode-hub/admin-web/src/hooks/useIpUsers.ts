import { useSyncExternalStore } from "react";
import { api } from "../api/endpoints.js";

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
const listeners = new Set<() => void>();

function publish(next: IpUsersSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

/** 立即重新读取人员标签，供页面的刷新按钮使用。 */
export async function refreshIpUsers(): Promise<void> {
  try {
    const result = await api.ipUsers();
    publish(result.available ? { available: true, users: result.users } : UNAVAILABLE_SNAPSHOT);
  } catch {
    publish(UNAVAILABLE_SNAPSHOT);
  }
}

/** 第一个订阅者出现时开始轮询，最后一个退出时停止：只在显示 IP 的页面存活期间读取。 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refreshIpUsers();
    timer = setInterval(() => void refreshIpUsers(), POLL_INTERVAL_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** IP 到使用人名的映射，所有调用方共用同一份轮询。 */
export function useIpUsers(): IpUsersSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot);
}
