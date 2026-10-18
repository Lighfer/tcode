import { useEffect, useEffectEvent } from "react";

/** 以固定间隔调用回调，回调始终读取最新闭包；`delayMs` 为 undefined 时暂停。 */
export function useInterval(callback: () => void, delayMs: number | undefined): void {
  const tick = useEffectEvent(callback);
  useEffect(() => {
    if (delayMs === undefined) return undefined;
    const timer = setInterval(tick, delayMs);
    return () => clearInterval(timer);
  }, [delayMs]);
}
