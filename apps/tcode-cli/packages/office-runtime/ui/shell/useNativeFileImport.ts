import { useCallback, useEffect, useRef } from "react";
import { MAX_FILE_BYTES } from "#office/contract.ts";
import { importSelectedFile } from "#ui/rpc.ts";
import { readOfficePageVisibility } from "./useDocumentRevision.ts";

/** 只拥有当前用户导入的取消权；页面隐藏不释放已打开文档或其他面板的资源。 */
export function useNativeFileImport(input: {
  hostContext?: unknown;
  tooLarge: string;
  onImporting(value: boolean): void;
  onOpen(path: string, signal?: AbortSignal): void | Promise<void>;
  onError(error: unknown, name: string): void;
}) {
  const current = useRef<AbortController | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const hostVisible = readOfficePageVisibility(input.hostContext);
  const stop = useCallback(() => {
    const previous = current.current;
    current.current = null;
    previous?.abort();
    if (previous) latest.current.onImporting(false);
  }, []);
  useEffect(() => {
    if (hostVisible === false || document.hidden) stop();
  }, [hostVisible, stop]);
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", stop);
      const previous = current.current;
      current.current = null;
      previous?.abort();
    };
  }, [stop]);
  return useCallback(async (file: File) => {
    if (readOfficePageVisibility(latest.current.hostContext) === false || document.hidden) return;
    current.current?.abort();
    const operation = new AbortController();
    current.current = operation;
    const { signal } = operation;
    latest.current.onImporting(true);
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error(latest.current.tooLarge);
      const path = await importSelectedFile(file, { signal });
      signal.throwIfAborted();
      if (current.current !== operation) return;
      // 打开和读取也属于这次导入，不能在文件复制完成后遗留不可取消的尾段。
      await latest.current.onOpen(path, signal);
    } catch (error) {
      if (!signal.aborted && current.current === operation)
        latest.current.onError(error, file.name);
    } finally {
      if (current.current === operation) {
        current.current = null;
        latest.current.onImporting(false);
      }
    }
  }, []);
}
