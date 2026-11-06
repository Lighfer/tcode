import { useEffect } from "react";
import type { Selection } from "#office/contract.ts";
import { call } from "#ui/rpc.ts";
import { getHost } from "#ui/host.ts";
import { readOfficePageVisibility } from "./useDocumentRevision.ts";

/** 可见位置报告只属于本页面；隐藏时取消报告，文档与其他后台执行仍由原owner保留。 */
export function useReportView(
  path: string | undefined,
  at: string | null,
  selection: Selection | null,
  context: unknown,
) {
  const visible = readOfficePageVisibility(context);
  useEffect(() => {
    if (!path || visible === false) return;
    let operation: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pageActive = true;
    const stop = () => {
      clearTimeout(timer);
      operation?.abort();
    };
    const sync = () => {
      stop();
      if (!pageActive || document.hidden) return;
      timer = setTimeout(() => {
        operation = new AbortController();
        void call(
          "report_view",
          { viewId: getHost().viewId, path, at, selection },
          { signal: operation.signal },
        ).catch(() => undefined);
      }, 400);
    };
    const hide = () => {
      pageActive = false;
      stop();
    };
    const show = () => {
      pageActive = true;
      sync();
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [path, at, selection, visible]);
}
