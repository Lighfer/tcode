import { useCallback, useRef, useState } from "react";
import { describeError } from "../api/describeError.js";
import { useToast } from "../components/Toast.js";
import { useI18n } from "../i18n/index.js";

/** 包装一次写操作：执行期间标记忙碌，失败时统一弹出本地化的错误提示并返回 `undefined`。 */
export function useAction(): {
  busy: boolean;
  run: <T>(task: () => Promise<T>, onError?: (message: string) => void) => Promise<T | undefined>;
} {
  const { t } = useI18n();
  const toast = useToast();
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
        const message = describeError(error, t);
        toast.error(message);
        onError?.(message);
        return undefined;
      } finally {
        submitting.current = false;
        setBusy(false);
      }
    },
    [t, toast],
  );

  return { busy, run };
}
