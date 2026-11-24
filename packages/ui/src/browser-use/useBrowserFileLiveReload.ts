import { useEffect, useRef, useState } from "react";
import type { IFileService, IFileWatcherService } from "@tcode/services";
import type { FileWatchEvent } from "@tcode/shared";
import {
  collectLiveReloadResourcePaths,
  fileUrlToLocalPath,
  fingerprintLiveReloadResources,
  isLiveReloadResourceChange,
  liveReloadPathKey,
  resolveLiveReloadWatchDirectories,
  shouldLiveReloadForChange,
  type LiveReloadResources,
} from "@/browser-use/browserLiveReloadUtils.js";
import { safeWebviewCall } from "@/embeddedBrowserHelpers.js";
import { logger } from "@/logger.js";

export {
  collectLiveReloadResourcePaths,
  fileUrlToLocalPath,
  fingerprintLiveReloadResources,
  isLiveReloadResourceChange,
  liveReloadPathKey,
  resolveLiveReloadWatchDirectories,
  shouldLiveReloadForChange,
  type LiveReloadResources,
} from "@/browser-use/browserLiveReloadUtils.js";

const LIVE_RELOAD_DEBOUNCE_MS = 300;

const READ_RESOURCE_URLS_EXPRESSION = `(() => {
  const urls = [location.href, ...performance.getEntriesByType("resource").map((entry) => entry.name)];
  for (const element of document.querySelectorAll("link[href], script[src], img, source, video, audio, iframe[src], embed[src], object[data]")) {
    for (const value of [element.href, element.src, element.currentSrc, element.data, element.poster]) {
      if (typeof value === "string" && value) urls.push(value);
    }
  }
  const visit = (sheet, depth) => {
    if (!sheet || depth > 4 || urls.length > 2000) return;
    const base = sheet.href || location.href;
    if (sheet.href) urls.push(sheet.href);
    let rules;
    try { rules = sheet.cssRules; } catch { return; }
    for (const rule of rules) {
      if (rule.styleSheet) visit(rule.styleSheet, depth + 1);
      for (const match of rule.cssText.matchAll(/url\\(\\s*["']?([^"')]+)["']?\\s*\\)/g)) {
        try { urls.push(new URL(match[1], base).href); } catch {}
      }
    }
  };
  for (const sheet of document.styleSheets) visit(sheet, 0);
  return urls;
})()`;

const COLLECT_RESOURCES_SCRIPT = `new Promise((resolve) => {
  const collect = () => resolve(${READ_RESOURCE_URLS_EXPRESSION});
  if (document.readyState === "complete") collect();
  else { window.addEventListener("load", collect, { once: true }); setTimeout(collect, 5000); }
})`;
const READ_RESOURCES_NOW_SCRIPT = READ_RESOURCE_URLS_EXPRESSION;
const READ_SCROLL_SCRIPT = "({ x: window.scrollX, y: window.scrollY })";

function buildRestoreScrollScript(x: number, y: number): string {
  return `new Promise((resolve) => {
  const restore = () => { window.scrollTo(${x}, ${y}); resolve(true); };
  if (document.readyState === "complete") restore();
  else window.addEventListener("load", restore, { once: true });
})`;
}

export interface BrowserLiveReloadWebview {
  reload(): void;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  addEventListener(type: "dom-ready", listener: () => void): void;
  removeEventListener(type: "dom-ready", listener: () => void): void;
}

function readScroll(value: unknown): { x: number; y: number } | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y } = value as { x?: unknown; y?: unknown };
  return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)
    ? { x, y }
    : null;
}

/** 仅在人类用户浏览本机 file HTML 页面时启用按实际引用资源的目录监听自动刷新。 */
export function useBrowserFileLiveReload({
  currentUrl,
  enabled,
  fileService,
  fileWatcherService,
  isOwnWrite,
  isVisible,
  webview,
}: {
  currentUrl: string;
  enabled: boolean;
  isOwnWrite?: (path: string) => Promise<boolean>;
  fileService: IFileService | undefined;
  fileWatcherService: IFileWatcherService | undefined;
  isVisible: boolean;
  webview: BrowserLiveReloadWebview | null;
}): void {
  const filePath = enabled ? fileUrlToLocalPath(currentUrl) : null;
  const pendingRef = useRef(false);
  const reloadRef = useRef<() => void>(() => {});
  const isVisibleRef = useRef(isVisible);
  isVisibleRef.current = isVisible;
  const fileServiceRef = useRef(fileService);
  fileServiceRef.current = fileService;
  const isOwnWriteRef = useRef(isOwnWrite);
  isOwnWriteRef.current = isOwnWrite;
  const resourcesRef = useRef<LiveReloadResources | null>(null);
  const readResourcePathsRef = useRef<() => Promise<string[]>>(async () => []);
  const [watchDirectories, setWatchDirectories] = useState<readonly string[]>([]);

  useEffect(() => {
    if (!webview) {
      reloadRef.current = () => {};
      return;
    }
    let disposed = false;
    let restoreListener: (() => void) | null = null;
    const clearRestoreListener = () => {
      if (restoreListener) webview.removeEventListener("dom-ready", restoreListener);
      restoreListener = null;
    };
    reloadRef.current = () => {
      pendingRef.current = false;
      void webview
        .executeJavaScript(READ_SCROLL_SCRIPT)
        .catch(() => null)
        .then((value) => {
          if (disposed) return;
          const scroll = readScroll(value);
          clearRestoreListener();
          if (scroll && (scroll.x !== 0 || scroll.y !== 0)) {
            const listener = () => {
              clearRestoreListener();
              void webview
                .executeJavaScript(buildRestoreScrollScript(scroll.x, scroll.y))
                .catch(() => {});
            };
            restoreListener = listener;
            webview.addEventListener("dom-ready", listener);
          }
          safeWebviewCall(() => webview.reload(), undefined);
        });
    };
    return () => {
      disposed = true;
      clearRestoreListener();
      reloadRef.current = () => {};
    };
  }, [webview]);

  useEffect(() => {
    if (!webview || !filePath) {
      resourcesRef.current = null;
      readResourcePathsRef.current = async () => [];
      setWatchDirectories([]);
      return;
    }
    let disposed = false;
    let generation = 0;
    const apply = async (urls: unknown) => {
      const current = ++generation;
      const paths = collectLiveReloadResourcePaths(filePath, urls);
      const resources = await fingerprintLiveReloadResources(fileServiceRef.current, paths);
      if (disposed || current !== generation) return;
      resourcesRef.current = resources;
      const directories = resolveLiveReloadWatchDirectories(paths);
      setWatchDirectories((previous) =>
        previous.length === directories.length &&
        previous.every((directory, index) => directory === directories[index])
          ? previous
          : directories,
      );
    };
    const collect = () =>
      webview
        .executeJavaScript(COLLECT_RESOURCES_SCRIPT)
        .catch(() => null)
        .then((urls) => (disposed ? undefined : apply(urls)));
    void apply(null);
    void collect();
    const handleDomReady = () => void collect();
    webview.addEventListener("dom-ready", handleDomReady);
    readResourcePathsRef.current = () =>
      webview
        .executeJavaScript(READ_RESOURCES_NOW_SCRIPT)
        .catch(() => null)
        .then((urls) => collectLiveReloadResourcePaths(filePath, urls));
    return () => {
      disposed = true;
      webview.removeEventListener("dom-ready", handleDomReady);
      readResourcePathsRef.current = async () => [];
    };
  }, [filePath, webview]);

  useEffect(() => {
    if (watchDirectories.length === 0 || !fileWatcherService) return;
    let cancelled = false;
    const watcherIds: string[] = [];
    const subscriptions: { dispose(): void }[] = [];
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleReload = () => {
      pendingRef.current = true;
      if (!isVisibleRef.current) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (!cancelled && isVisibleRef.current && pendingRef.current) reloadRef.current();
      }, LIVE_RELOAD_DEBOUNCE_MS);
    };
    const handleChange = async (event: FileWatchEvent) => {
      const resources = resourcesRef.current;
      if (!resources) return;
      if (await isLiveReloadResourceChange(event, resources, fileServiceRef.current)) {
        if (cancelled) return;
        const mainFilePath = [...resources.paths.values()][0];
        const mainKey = mainFilePath === undefined ? null : liveReloadPathKey(mainFilePath);
        const refreshed = await fingerprintLiveReloadResources(fileServiceRef.current, [
          ...resources.paths.values(),
        ]);
        if (cancelled) return;
        const changedKeys = event.changedPath
          ? [liveReloadPathKey(event.changedPath)]
          : [...refreshed.fingerprints].flatMap(([key, fingerprint]) =>
              resources.fingerprints.get(key) === fingerprint ? [] : [key],
            );
        const onlyMainChanged =
          mainKey !== null && changedKeys.length > 0 && changedKeys.every((key) => key === mainKey);
        const mainFingerprint = mainKey === null ? undefined : refreshed.fingerprints.get(mainKey);
        if (
          onlyMainChanged &&
          mainKey !== null &&
          mainFingerprint !== undefined &&
          mainFingerprint !== "unknown" &&
          mainFingerprint !== "missing" &&
          mainFingerprint === resources.fingerprints.get(mainKey)
        ) {
          return;
        }
        if (mainFilePath && onlyMainChanged && (await isOwnWriteRef.current?.(mainFilePath))) {
          const fingerprint = refreshed.fingerprints.get(mainKey);
          if (!cancelled && resourcesRef.current === resources && fingerprint !== undefined) {
            const fingerprints = new Map(resources.fingerprints);
            fingerprints.set(mainKey, fingerprint);
            resourcesRef.current = { ...resources, fingerprints };
          }
          return;
        }
        if (!cancelled) scheduleReload();
        return;
      }
      const changedPath = event.changedPath;
      if (!changedPath || cancelled || !shouldLiveReloadForChange(changedPath)) return;
      const changedKey = liveReloadPathKey(changedPath);
      const paths = await readResourcePathsRef.current();
      if (!cancelled && paths.some((path) => liveReloadPathKey(path) === changedKey)) {
        scheduleReload();
      }
    };

    for (const directory of watchDirectories) {
      void fileWatcherService
        .watch({ path: directory, recursive: false })
        .then(({ id }) => {
          if (cancelled) {
            void fileWatcherService.unwatch({ id });
            return;
          }
          watcherIds.push(id);
          subscriptions.push(
            fileWatcherService.onDynamicChange(id)((event) => void handleChange(event)),
          );
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          logger.warn("[browser-use] 监听本地页面资源目录失败，该目录的自动刷新不可用", {
            error: error instanceof Error ? error.message : String(error),
          });
        });
    }

    return () => {
      cancelled = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      for (const subscription of subscriptions) subscription.dispose();
      for (const id of watcherIds) void fileWatcherService.unwatch({ id }).catch(() => {});
    };
  }, [watchDirectories, fileWatcherService]);

  useEffect(() => {
    pendingRef.current = false;
  }, [filePath]);

  useEffect(() => {
    if (isVisible && pendingRef.current) reloadRef.current();
  }, [isVisible]);
}
