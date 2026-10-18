import { App } from "antd";
import { useCallback, useState } from "react";
import { formatBytes } from "../lib/format.js";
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
    onError?: (message: string) => void,
  ) => Promise<T | undefined>;
} {
  const { notification } = App.useApp();
  const { busy, run } = useAction();
  const [progress, setProgress] = useState(0);

  const start = useCallback(
    async <T>(
      file: File,
      task: (onProgress: (fraction: number) => void) => Promise<T>,
      onError?: (message: string) => void,
    ): Promise<T | undefined> => {
      if (maxUploadBytes !== undefined && file.size > maxUploadBytes) {
        const message = `文件 ${formatBytes(file.size)} 超过 Hub 的单次上传上限 ${formatBytes(maxUploadBytes)}`;
        if (onError) onError(message);
        else notification.error({ title: "无法上传", description: message, duration: 0 });
        return undefined;
      }
      setProgress(0);
      return run(() => task(setProgress), onError);
    },
    [maxUploadBytes, notification, run],
  );

  return { busy, progress, start };
}
