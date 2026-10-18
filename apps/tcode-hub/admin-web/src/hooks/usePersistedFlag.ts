import { useCallback, useState } from "react";

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    // 隐私模式或存储被禁用时按默认值处理。
    return false;
  }
}

/** 布尔界面偏好，保存在浏览器本地；只用于布局，不含任何服务端事实。 */
export function usePersistedFlag(key: string): [boolean, () => void] {
  const [flag, setFlag] = useState(() => readFlag(key));
  const toggle = useCallback(() => {
    setFlag((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // 存储不可用时仅在本次会话内生效。
      }
      return next;
    });
  }, [key]);
  return [flag, toggle];
}
