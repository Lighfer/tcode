import { useCallback, useState } from "react";
import { useI18n } from "../i18n/index.js";
import { formatBytes } from "../lib/format.js";
import { useToast } from "../components/Toast.js";
import { useAction } from "./useAction.js";

/**
 * 带进度的上传：上传前按 Hub 公布的上限预检大小，避免把大文件传完才被拒绝
 * （无 Content-Length 的超限请求会被 Hub 直接断开连接，浏览器只能看到网络错误）。
 */
export function useUpload(maxUploadBytes: number | undefined): {
  busy: boolean;
  progress: number;
  start: <T>(
    file: File,
    task: (onProgress: (fraction: number) => void) => Promise<T>,
  ) => Promise<T | undefined>;
} {
  const { t } = useI18n();
  const toast = useToast();
  const { busy, run } = useAction();
  const [progress, setProgress] = useState(0);

  const start = useCallback(
    async <T>(
      file: File,
      task: (onProgress: (fraction: number) => void) => Promise<T>,
    ): Promise<T | undefined> => {
      if (maxUploadBytes !== undefined && file.size > maxUploadBytes) {
        toast.error(
          t("error.fileTooLarge", {
            size: formatBytes(file.size),
            limit: formatBytes(maxUploadBytes),
          }),
        );
        return undefined;
      }
      setProgress(0);
      return run(() => task(setProgress));
    },
    [maxUploadBytes, run, t, toast],
  );

  return { busy, progress, start };
}
