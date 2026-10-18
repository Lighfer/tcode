import { useCallback, useState } from "react";

/**
 * 保存在浏览器本地的列表偏好（如表格列选择），只用于布局，不含任何服务端事实。
 * `sanitize` 把读到的内容收敛为合法值，返回 null 表示没有有效内容，此时使用 `fallback`；
 * 隐私模式或存储被禁用时仅在本次会话内生效。
 */
export function usePersistedList<T extends string>(
  key: string,
  sanitize: (value: unknown) => T[] | null,
  fallback: readonly T[],
): [readonly T[], (next: readonly T[]) => void] {
  const [list, setList] = useState<readonly T[]>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return (raw === null ? null : sanitize(JSON.parse(raw))) ?? fallback;
    } catch {
      return fallback;
    }
  });
  const update = useCallback(
    (next: readonly T[]) => {
      setList(next);
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // 存储不可用时仅在本次会话内生效。
      }
    },
    [key],
  );
  return [list, update];
}
