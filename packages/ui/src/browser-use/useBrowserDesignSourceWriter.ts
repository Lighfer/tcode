import { useCallback, useEffect, useRef, useState } from "react";
import type { IFileService } from "@tcode/services";
import { BROWSER_LOCAL_PREVIEW_SCHEME, type IPlatformService } from "@tcode/shared";
import {
  locateSourceCssVariable,
  locateSourceElement,
  rewriteSourceCssVariable,
  rewriteSourceElement,
  type DesignRuntimeCommand,
  type DesignSelectedElement,
} from "@tcode/design-runtime";
import { fileUrlToLocalPath, liveReloadPathKey } from "@/browser-use/useBrowserFileLiveReload.js";
import { toast } from "@/components/ui/toast.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";

interface ElementChange {
  selector: string;
  styleBefore: string | null;
  styleAfter: string | null;
  textBefore?: string;
  textAfter?: string;
}

interface VariableChange {
  name: string;
  before: string;
  after: string;
}

interface WriteEntry {
  path: string;
  before: string;
  after: string;
  elements: ElementChange[];
  variables: VariableChange[];
}

type WritePlan = Omit<WriteEntry, "path" | "before">;

export type DesignWriteResult = "written" | "failed" | "stale";

export interface DesignSourceCheck {
  readable: boolean;
  elements: Array<{ located: boolean; textWritable: boolean }>;
}

export interface DesignElementEdit {
  selection: DesignSelectedElement;
  styles?: Record<string, string | null>;
  text?: string;
}

const OWN_WRITE_HISTORY = 4;

/**
 * 本机 HTML 文件才能写回；其他页面为 null。
 * 以前按页面当前地址解码出源文件，页面用 history.replaceState 把预览地址里的源目录
 * 改到目录外（同 origin，不重新加载）后，写回会落到目录外的 HTML。现在只认 main 验签还原的源文件。
 */
async function resolveDesignSourcePath(
  platform: IPlatformService,
  pageUrl: string,
): Promise<string | null> {
  if (!pageUrl.startsWith(`${BROWSER_LOCAL_PREVIEW_SCHEME}:`)) return null;
  try {
    const sourceUrl = await platform.resolveBrowserPreviewSource?.(pageUrl);
    return sourceUrl ? fileUrlToLocalPath(sourceUrl) : null;
  } catch (error) {
    logger.warn("[BrowserDesign] 还原源文件失败", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/** 设计模式属性面板的串行写回、失败回滚与撤销/重做栈。 */
export function useBrowserDesignSourceWriter({
  fileService,
  pageKey,
  run,
  setVariablePreview,
}: {
  fileService: IFileService | undefined;
  /** 不含 hash 的页面地址：据此还原源文件；换页面时撤销栈与排队中的任务作废 */
  pageKey: string;
  run: (command: DesignRuntimeCommand) => Promise<unknown>;
  setVariablePreview: (name: string, value: string | null) => void;
}) {
  const { intl } = useTCodeIntl();
  const platform = usePlatform();
  // 按不含 hash 的 pageKey 还原：hash 不影响源文件，避免翻页改 hash 时重新还原、面板短暂变只读。
  // 还原是 IPC，放进 effect 而不是 useMemo，避免并发渲染或 StrictMode 重复执行请求。
  // 读写都等这次还原的 promise，不会在还原前按空路径判成读不了；面板展示用的 path 在还原后才有值。
  const sourceRef = useRef<{ key: string; promise: Promise<string | null> } | null>(null);
  const [resolvedSource, setResolvedSource] = useState<{
    key: string;
    path: string | null;
  } | null>(null);
  useEffect(() => {
    let current = true;
    const promise = resolveDesignSourcePath(platform, pageKey);
    sourceRef.current = { key: pageKey, promise };
    void promise.then((path) => {
      if (current) setResolvedSource({ key: pageKey, path });
    });
    return () => {
      current = false;
    };
  }, [platform, pageKey]);
  const path = resolvedSource?.key === pageKey ? resolvedSource.path : null;
  /** 本次渲染页面的源文件；排队任务执行时页面已换就拿不到（null），不会写到新页面的文件 */
  const sourcePath = useCallback(
    (): Promise<string | null> =>
      sourceRef.current?.key === pageKey ? sourceRef.current.promise : Promise.resolve(null),
    [pageKey],
  );
  const undoRef = useRef<WriteEntry[]>([]);
  const redoRef = useRef<WriteEntry[]>([]);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const generationRef = useRef(0);
  const ownWriteRef = useRef<{ key: string; contents: string[] } | null>(null);

  useEffect(() => {
    generationRef.current += 1;
    undoRef.current = [];
    redoRef.current = [];
    ownWriteRef.current = null;
  }, [pageKey]);

  const warn = useCallback(
    (id: string) =>
      toast(intl.formatMessage({ id }), {
        variant: "warning",
        position: "bottom-center",
        dedupeKey: `browser-design-${id}`,
      }),
    [intl],
  );

  const enqueue = useCallback(<T>(task: (alive: () => boolean) => Promise<T>): Promise<T> => {
    const generation = generationRef.current;
    const next = queueRef.current.then(() => task(() => generationRef.current === generation));
    queueRef.current = next.catch(() => undefined);
    return next;
  }, []);

  const read = useCallback(async (): Promise<string | null> => {
    const path = await sourcePath();
    if (!path || !fileService) return null;
    try {
      return (await fileService.readDesignSourceFile({ path })).content;
    } catch (error) {
      logger.warn("[BrowserDesign] 读源文件失败", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }, [fileService, sourcePath]);

  const write = useCallback(
    async (expected: string, content: string): Promise<"written" | "changed" | "error"> => {
      const path = await sourcePath();
      if (!path || !fileService) return "error";
      const key = liveReloadPathKey(path);
      const previous = ownWriteRef.current?.key === key ? ownWriteRef.current.contents : [];
      const own = { key, contents: [...previous.slice(-(OWN_WRITE_HISTORY - 1)), content] };
      ownWriteRef.current = own;
      const forget = () => {
        if (ownWriteRef.current === own) ownWriteRef.current = { key, contents: previous };
      };
      try {
        const { written } = await fileService.writeDesignSourceFile({
          path,
          expectedContent: expected,
          content,
        });
        if (!written) forget();
        return written ? "written" : "changed";
      } catch (error) {
        forget();
        logger.warn("[BrowserDesign] 写源文件失败", {
          error: error instanceof Error ? error.message : String(error),
        });
        return "error";
      }
    },
    [fileService, sourcePath],
  );

  const isOwnWrite = useCallback(
    async (changedPath: string): Promise<boolean> => {
      const own = ownWriteRef.current;
      if (!own || own.key !== liveReloadPathKey(changedPath) || !fileService) return false;
      try {
        const { content } = await fileService.readDesignSourceFile({ path: changedPath });
        if (own.contents.includes(content)) {
          const current = ownWriteRef.current;
          const index = current?.key === own.key ? current.contents.indexOf(content) : -1;
          if (current && index >= 0) {
            ownWriteRef.current = { key: current.key, contents: current.contents.slice(index + 1) };
          }
          return true;
        }
      } catch {
        // 读不到按外部改动刷新
      }
      if (ownWriteRef.current === own) ownWriteRef.current = null;
      return false;
    },
    [fileService],
  );

  const checkWritable = useCallback(
    async (selections: readonly DesignSelectedElement[]): Promise<DesignSourceCheck> => {
      const source = await read();
      return {
        readable: source !== null,
        elements: selections.map((selection) => {
          const location = source === null ? null : locateSourceElement(source, selection.source);
          return { located: location !== null, textWritable: location?.text != null };
        }),
      };
    },
    [read],
  );

  const applyToPage = useCallback(
    (entry: Pick<WriteEntry, "elements" | "variables">, direction: "before" | "after") => {
      for (const change of entry.elements) {
        const style = direction === "before" ? change.styleBefore : change.styleAfter;
        void run({ type: "set-element-style", selector: change.selector, style });
        const text = direction === "before" ? change.textBefore : change.textAfter;
        if (text !== undefined)
          void run({ type: "set-element-text", selector: change.selector, text });
      }
      for (const change of entry.variables) {
        setVariablePreview(change.name, direction === "before" ? change.before : change.after);
      }
    },
    [run, setVariablePreview],
  );

  const commit = useCallback(
    (plan: (source: string) => WritePlan | null, revert: (source: string | null) => void) =>
      enqueue(async (alive): Promise<DesignWriteResult> => {
        const path = await sourcePath();
        // 排队期间换了页面时还原结果取不到（null），这是过期任务，不是写回失败：先判 alive，不重读新页面的选中
        if (!alive()) return "stale";
        if (!path) return "failed";
        const before = await read();
        if (!alive()) return "stale";
        const fail = (messageId: string): DesignWriteResult => {
          warn(messageId);
          revert(before);
          return "failed";
        };
        if (before === null) return fail("browser.design.source.writeFailed");
        const result = plan(before);
        if (!result) return fail("browser.design.source.notFound");
        if (result.after === before) return "written";
        const outcome = await write(before, result.after);
        if (!alive()) return "stale";
        if (outcome !== "written") {
          return fail(
            outcome === "changed"
              ? "browser.design.source.changed"
              : "browser.design.source.writeFailed",
          );
        }
        const entry = { path, before, ...result };
        undoRef.current.push(entry);
        redoRef.current = [];
        applyToPage(entry, "after");
        return "written";
      }),
    [applyToPage, enqueue, read, sourcePath, warn, write],
  );

  const commitElements = useCallback(
    (edits: readonly DesignElementEdit[]) =>
      commit(
        (source) => {
          let after = source;
          const elements: ElementChange[] = [];
          for (const edit of edits) {
            const location = locateSourceElement(after, edit.selection.source);
            if (!location) return null;
            const next = rewriteSourceElement(after, location, {
              ...(edit.styles ? { styles: edit.styles } : {}),
              ...(edit.text !== undefined ? { text: edit.text } : {}),
            });
            if (next === null) return null;
            const written = locateSourceElement(next, edit.selection.source);
            elements.push({
              selector: edit.selection.element.selector ?? "",
              styleBefore: location.style?.value ?? null,
              styleAfter: written?.style?.value ?? null,
              ...(edit.text !== undefined
                ? { textBefore: location.text?.value ?? "", textAfter: edit.text }
                : {}),
            });
            after = next;
          }
          return { after, elements, variables: [] };
        },
        (source) => {
          for (const edit of edits) {
            const selector = edit.selection.element.selector ?? "";
            const location =
              source === null ? null : locateSourceElement(source, edit.selection.source);
            const style = location
              ? (location.style?.value ?? null)
              : edit.selection.styleAttribute;
            void run({ type: "set-element-style", selector, style });
            const text = location?.text?.value ?? edit.selection.editable.text;
            if (edit.text !== undefined && text !== null) {
              void run({ type: "set-element-text", selector, text });
            }
          }
        },
      ),
    [commit, run],
  );

  const commitVariable = useCallback(
    (name: string, value: string) =>
      commit(
        (source) => {
          const range = locateSourceCssVariable(source, name);
          const after = range ? rewriteSourceCssVariable(source, name, value) : null;
          if (!range || after === null) return null;
          const before = source.slice(range.start, range.end);
          return { after, elements: [], variables: [{ name, before, after: value }] };
        },
        (source) => {
          const range = source === null ? null : locateSourceCssVariable(source, name);
          setVariablePreview(
            name,
            source !== null && range ? source.slice(range.start, range.end) : null,
          );
        },
      ),
    [commit, setVariablePreview],
  );

  const step = useCallback(
    (redo: boolean) =>
      enqueue(async (alive): Promise<DesignWriteResult> => {
        const from = redo ? redoRef.current : undoRef.current;
        const entry = from[from.length - 1];
        if (!entry) return "failed";
        const current = await read();
        if (!alive()) return "stale";
        const expected = redo ? entry.before : entry.after;
        const outcome =
          current === expected
            ? await write(expected, redo ? entry.after : entry.before)
            : "changed";
        if (!alive()) return "stale";
        if (outcome !== "written") {
          undoRef.current = [];
          redoRef.current = [];
          warn("browser.design.source.undoUnavailable");
          return "failed";
        }
        from.pop();
        (redo ? undoRef : redoRef).current.push(entry);
        applyToPage(entry, redo ? "after" : "before");
        return "written";
      }),
    [applyToPage, enqueue, read, warn, write],
  );

  return {
    canWrite: path !== null && fileService !== undefined,
    fileName: path?.split(/[\\/]/u).pop() ?? null,
    checkWritable,
    commitElements,
    commitVariable,
    isOwnWrite,
    undo: useCallback(() => step(false), [step]),
    redo: useCallback(() => step(true), [step]),
  };
}
