import { App } from "antd";
import { useCallback, useRef, useState } from "react";
import { describeError } from "../api/describeError.js";

/**
 * 包装一次写操作：执行期间标记忙碌，失败时返回 `undefined`。
 * 传入 `onError` 时由调用方把原因显示在抽屉或确认框里（草稿保持不变）；
 * 没有就近的显示位置时，弹出不自动消失的错误通知。
 */
export function useAction(): {
  busy: boolean;
  run: <T>(task: () => Promise<T>, onError?: (message: string) => void) => Promise<T | undefined>;
} {
  const { notification } = App.useApp();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const run = useCallback(
    async <T>(
      task: () => Promise<T>,
      onError?: (message: string) => void,
    ): Promise<T | undefined> => {
      // 同帧重复提交发生在忙碌状态渲染之前；用同步入口锁避免第一次成功后第二次又报版本冲突。
      if (submitting.current) return undefined;
      submitting.current = true;
      setBusy(true);
      try {
        return await task();
      } catch (error) {
        const message = describeError(error);
        if (onError) onError(message);
        else notification.error({ title: "操作失败", description: message, duration: 0 });
        return undefined;
      } finally {
        submitting.current = false;
        setBusy(false);
      }
    },
    [notification],
  );

  return { busy, run };
}
