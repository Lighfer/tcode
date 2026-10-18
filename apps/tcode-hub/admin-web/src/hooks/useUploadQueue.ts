import { useCallback, useRef, useState } from "react";
import { describeError } from "../api/describeError.js";
import { api } from "../api/endpoints.js";
import { runUploadQueue } from "../lib/uploadBatch.js";

export type UploadRowStatus = "pending" | "uploading" | "done" | "failed";

export interface UploadRowState {
  readonly status: UploadRowStatus;
  /** 当前文件的上传进度，0 到 1。 */
  readonly progress: number;
  readonly error: string | null;
  /** 上传成功后 Hub 返回的 SHA-512，用于与发版记录核对。 */
  readonly sha512: string | null;
}

export interface UploadJob {
  readonly id: string;
  readonly path: string;
  readonly file: File;
}

const PENDING: UploadRowState = { status: "pending", progress: 0, error: null, sha512: null };

/**
 * 更新源批量上传的执行状态：文件串行上传，失败即停；`start` 只处理传入的文件，
 * 因此用剩余的文件再次调用就是从失败处继续。结束时（成功或中止）通知调用方本次成功的数量。
 */
export function useUploadQueue(onSettled: (uploadedCount: number) => void) {
  const [states, setStates] = useState<Readonly<Record<string, UploadRowState>>>({});
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const lastPercent = useRef(-1);

  const patch = useCallback((id: string, next: Partial<UploadRowState>) => {
    setStates((current) => ({ ...current, [id]: { ...(current[id] ?? PENDING), ...next } }));
  }, []);

  const start = useCallback(
    async (jobs: readonly UploadJob[]) => {
      // 同一帧里的重复点击发生在忙碌状态渲染之前，用同步入口锁避免同一批文件被传两次。
      if (running.current || jobs.length === 0) return;
      running.current = true;
      setBusy(true);
      let uploaded = 0;
      try {
        await runUploadQueue(
          jobs,
          (job, onProgress) => api.uploadStaticFile(job.path, job.file, onProgress),
          {
            onStart: (id) => {
              lastPercent.current = -1;
              patch(id, { status: "uploading", progress: 0, error: null });
            },
            // 浏览器每次进度事件都会触发，百分比没变化时不重复渲染。
            onProgress: (id, fraction) => {
              const percent = Math.round(fraction * 100);
              if (percent === lastPercent.current) return;
              lastPercent.current = percent;
              patch(id, { progress: fraction });
            },
            onDone: (id, result) => {
              uploaded += 1;
              patch(id, { status: "done", progress: 1, sha512: result.sha512 });
            },
            onFail: (id, error) => patch(id, { status: "failed", error: describeError(error) }),
          },
        );
      } finally {
        running.current = false;
        setBusy(false);
        onSettled(uploaded);
      }
    },
    [onSettled, patch],
  );

  const reset = useCallback(() => setStates({}), []);

  return { states, busy, start, reset };
}
