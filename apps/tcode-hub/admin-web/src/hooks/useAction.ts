import { useCallback, useState } from "react";
import { describeError } from "../api/describeError.js";
import { useToast } from "../components/Toast.js";
import { useI18n } from "../i18n/index.js";

/** 包装一次写操作：执行期间标记忙碌，失败时统一弹出本地化的错误提示并返回 `undefined`。 */
export function useAction(): {
  busy: boolean;
  run: <T>(task: () => Promise<T>) => Promise<T | undefined>;
} {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async <T>(task: () => Promise<T>): Promise<T | undefined> => {
      setBusy(true);
      try {
        return await task();
      } catch (error) {
        toast.error(describeError(error, t));
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [t, toast],
  );

  return { busy, run };
}
