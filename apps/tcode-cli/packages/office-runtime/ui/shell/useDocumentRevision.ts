import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "#ui/rpc.ts";
import type { LoadedDoc } from "#ui/shell/state.ts";

const CHECK_INTERVAL_MS = 4000;
const VISIBILITY_CONTEXT_KEY = "tcode/visibility";

/** 只读宿主现有页面可见事实；旧宿主缺字段时保留浏览器可见性兼容。 */
export function readOfficePageVisibility(context: unknown): boolean | undefined {
  if (!context || typeof context !== "object") return undefined;
  const value = (context as Record<string, unknown>)[VISIBILITY_CONTEXT_KEY];
  return value &&
    typeof value === "object" &&
    "visible" in value &&
    typeof value.visible === "boolean"
    ? value.visible
    : undefined;
}

/**
 * 页内文件检查只持有一个在途请求；隐藏或卸载沿原MCP取消链释放，不拥有文档/权限事实。
 * 真正失败暂停周期等待显式重试，避免审批未决或拒绝时持续制造新请求。
 */
export function useDocumentRevision(input: {
  document: LoadedDoc | null;
  enabled: boolean;
  hostContext?: unknown;
  ignoredRevision?: { readonly current: string | null };
  onRevision(revision: string): void;
}) {
  const [failure, setFailure] = useState<{ documentKey: number; message: string } | null>(null);
  const error = failure && failure.documentKey === input.document?.key ? failure.message : null;
  const hostVisible = readOfficePageVisibility(input.hostContext);
  // React已渲染新文档而旧effect尚未清理时，也不能把旧检查结果交给新回调。
  const currentDocument = useRef(input.document);
  currentDocument.current = input.document;
  const revision = useRef(input.onRevision);
  revision.current = input.onRevision;
  const retryAction = useRef<(() => void) | undefined>(undefined);
  const retry = useCallback(() => retryAction.current?.(), []);

  useEffect(() => {
    if (!input.document || !input.enabled) return;
    const doc = input.document;
    let disposed = false,
      pageActive = true,
      failed = error !== null;
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    const visible = () =>
      pageActive && hostVisible !== false && document.visibilityState === "visible";
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
      request?.abort();
    };
    const check = () => {
      if (disposed || failed || request || !visible()) return;
      const controller = new AbortController();
      request = controller;
      void call<{ revision: string }>(
        "check_document",
        { path: doc.info.path },
        { signal: controller.signal },
      )
        .then(
          ({ revision: value }) => {
            if (
              !disposed &&
              !controller.signal.aborted &&
              currentDocument.current === doc &&
              value !== doc.info.revision &&
              value !== input.ignoredRevision?.current
            )
              revision.current(value);
          },
          (cause: unknown) => {
            if (disposed || controller.signal.aborted) return;
            failed = true;
            clearInterval(timer);
            timer = undefined;
            setFailure({
              documentKey: doc.key,
              message: cause instanceof Error ? cause.message : String(cause),
            });
          },
        )
        .finally(() => {
          if (request === controller) request = undefined;
        });
    };
    const sync = () => {
      if (!visible()) stop();
      else if (!timer && !failed) timer = setInterval(check, CHECK_INTERVAL_MS);
    };
    const hide = () => {
      pageActive = false;
      stop();
    };
    const show = () => {
      pageActive = true;
      sync();
    };
    retryAction.current = () => {
      failed = false;
      setFailure(null);
      sync();
      check();
    };
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    sync();
    return () => {
      disposed = true;
      retryAction.current = undefined;
      stop();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [input.document, input.enabled, input.ignoredRevision, hostVisible]);
  return { error, retry };
}
