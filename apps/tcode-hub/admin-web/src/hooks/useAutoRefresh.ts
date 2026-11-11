import { useEffect, useEffectEvent, useState } from "react";
import { createAutoRefreshGate } from "../lib/autoRefresh.js";
import { useInterval } from "./useInterval.js";

/**
 * 按固定间隔自动刷新一份数据。页面隐藏或上一次请求还没返回时不发起请求，
 * 隐藏期间错过的刷新在页面重新可见时补一次，规则见 `createAutoRefreshGate`。
 * `busy` 表示这份数据的上一次请求仍在进行；`intervalMs` 为 undefined 时暂停。
 * 手动刷新与写入后的刷新直接调用 `refresh`，不经过这里。
 */
export function useAutoRefresh(
  refresh: () => void,
  intervalMs: number | undefined,
  busy: boolean,
): void {
  const [gate] = useState(createAutoRefreshGate);

  useInterval(() => {
    if (gate.tick({ hidden: document.hidden, busy })) refresh();
  }, intervalMs);

  const onVisibilityChange = useEffectEvent(() => {
    if (!document.hidden && gate.becameVisible({ busy })) refresh();
  });
  useEffect(() => {
    if (intervalMs === undefined) return undefined;
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [intervalMs]);
}
