import { useCallback, useSyncExternalStore } from "react";

/** 订阅媒体查询结果；只在浏览器中运行，初值直接读取当前匹配状态。 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
