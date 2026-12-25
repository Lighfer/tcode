import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BROWSER_LOCAL_PREVIEW_SCHEME } from "@tcode/shared";

interface StorageMock {
  length: number;
  clear(): void;
  getItem(key: string): string | null;
  key(index: number): string | null;
  removeItem(key: string): void;
  setItem(key: string, value: string): void;
}

function createWindowStorageEnv(initialEntries: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initialEntries));
  const listeners = new Map<string, Set<(event: unknown) => void>>();

  const localStorage: StorageMock = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };

  const windowObj = {
    localStorage,
    addEventListener(type: string, listener: (event: unknown) => void) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type: string, listener: (event: unknown) => void) {
      listeners.get(type)?.delete(listener);
    },
    dispatchStorage(key: string | null, newValue: string | null) {
      for (const listener of listeners.get("storage") ?? []) {
        listener({ storageArea: localStorage, key, newValue });
      }
    },
  };

  return { store, localStorage, windowObj };
}

function buildSignedPreviewUrl(
  signatureHex: string,
  rootFileDirUrl: string,
  fileName: string,
  suffix = "",
): string {
  return `${BROWSER_LOCAL_PREVIEW_SCHEME}://${signatureHex}/${encodeURIComponent(rootFileDirUrl)}/${encodeURIComponent(fileName)}${suffix}`;
}

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

after(() => {
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, "window", originalWindowDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, "window");
  }
  if (originalLocalStorageDescriptor) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorageDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("本地 HTML 预览地址 tcode-html:// 经解包为 file:// 后可记录、更新标题、跨重启去重与删除", async () => {
  const scopeKey = JSON.stringify(["C:/Projects/demo", ""]);
  const legacyScopeKey = JSON.stringify(["C:/Projects/demo", "", "session-1"]);
  const storageKey = `tcode-browser-recent-visits:${scopeKey}`;
  const legacyStorageKey = `tcode-browser-recent-visits:${legacyScopeKey}`;
  const sigSession1 = "a".repeat(64);
  const sigSession2 = "b".repeat(64);
  const rootDir = "file:///C:/Projects/demo/preview/";
  const sourceFileUrl = "file:///C:/Projects/demo/preview/report%20v1.html?tab=summary#top";
  const signedUrlRun1 = buildSignedPreviewUrl(
    sigSession1,
    rootDir,
    "report v1.html",
    "?tab=summary#top",
  );
  const signedUrlRun2 = buildSignedPreviewUrl(
    sigSession2,
    rootDir,
    "report v1.html",
    "?tab=summary#top",
  );

  // 模拟启动前本地存储已有旧签名记录，验证冷启动 loadRecentVisits 自动解包回 file://。
  const legacySignedUrl = buildSignedPreviewUrl("c".repeat(64), rootDir, "legacy.html");
  const { store, localStorage, windowObj } = createWindowStorageEnv({
    [legacyStorageKey]: JSON.stringify([
      {
        url: legacySignedUrl,
        title: "Legacy Local Page",
        faviconUrl: null,
        lastVisitedAt: 1000,
      },
    ]),
  });

  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: windowObj,
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: localStorage,
  });

  const visitsStore = await import("../src/store/browserRecentVisitsStore.js");

  // 1. 合法 tcode-html:// 解包为 file://；恶意/无效 tcode-html:// 与 about:blank 被拒绝。
  assert.equal(visitsStore.isTrackableBrowserVisitUrl(signedUrlRun1), true);
  assert.equal(visitsStore.resolveTrackableBrowserVisitUrl(signedUrlRun1), sourceFileUrl);
  assert.equal(
    visitsStore.isTrackableBrowserVisitUrl(`${BROWSER_LOCAL_PREVIEW_SCHEME}://not-valid/demo.html`),
    false,
  );
  assert.equal(visitsStore.isTrackableBrowserVisitUrl("about:blank"), false);

  // 2. 启动加载时旧签名记录已迁移为 file:// 并回写存储。
  const loadedAfterBoot = visitsStore.readBrowserRecentVisits(scopeKey);
  assert.equal(loadedAfterBoot.length, 1);
  assert.equal(loadedAfterBoot[0]?.url, "file:///C:/Projects/demo/preview/legacy.html");
  assert.equal(store.has(legacyStorageKey), false);
  assert.equal(store.has(storageKey), true);

  // 3. did-navigate 携带 tcode-html:// 时，落盘 URL 必须为 file:// 而非 tcode-html://。
  visitsStore.recordBrowserVisit(scopeKey, {
    url: signedUrlRun1,
    title: "",
    faviconUrl: null,
    lastVisitedAt: 2000,
  });
  const afterNavigate = visitsStore.readBrowserRecentVisits(scopeKey);
  assert.equal(afterNavigate[0]?.url, sourceFileUrl);

  const persistedAfterNavigate = JSON.parse(store.get(storageKey) ?? "[]") as Array<{
    url: string;
    title: string;
  }>;
  assert.equal(persistedAfterNavigate[0]?.url, sourceFileUrl);

  // 4. page-title-updated / page-favicon-updated 传入签名 URL 或解包 URL 均能命中并更新 metadata。
  visitsStore.updateBrowserVisitMetadata(scopeKey, signedUrlRun1, 2000, {
    title: "设计评审报告",
    faviconUrl: null,
  });
  visitsStore.updateBrowserVisitMetadata(scopeKey, sourceFileUrl, 2000, {
    title: "",
    faviconUrl: `${BROWSER_LOCAL_PREVIEW_SCHEME}://${sigSession1}/${encodeURIComponent(rootDir)}/favicon.ico`,
  });
  assert.equal(visitsStore.readBrowserRecentVisits(scopeKey)[0]?.title, "设计评审报告");

  const persistedWithTitle = JSON.parse(store.get(storageKey) ?? "[]") as Array<{
    url: string;
    title: string;
    faviconUrl: string | null;
  }>;
  assert.equal(persistedWithTitle[0]?.url, sourceFileUrl);
  assert.equal(persistedWithTitle[0]?.title, "设计评审报告");
  assert.equal(persistedWithTitle[0]?.faviconUrl, null);

  // 5. 模拟应用重启后 HMAC 签名变为 sigSession2：再次访问同一文件应命中并合并同一条目且保留标题。
  visitsStore.recordBrowserVisit(scopeKey, {
    url: signedUrlRun2,
    title: "",
    faviconUrl: null,
    lastVisitedAt: 3000,
  });
  const afterSecondRun = visitsStore.readBrowserRecentVisits(scopeKey);
  assert.equal(afterSecondRun.filter((item) => item.url === sourceFileUrl).length, 1);
  assert.equal(afterSecondRun[0]?.title, "设计评审报告");
  assert.equal(afterSecondRun[0]?.lastVisitedAt, 3000);

  // 6. 删除记录支持传入原始 file:// 或运行时 tcode-html://。
  visitsStore.removeBrowserRecentVisit(scopeKey, signedUrlRun2);
  assert.equal(
    visitsStore.readBrowserRecentVisits(scopeKey).some((item) => item.url === sourceFileUrl),
    false,
  );

  // 7. 跨窗口 storage 事件同步若收到 tcode-html:// 载荷也能正常解包展示。
  windowObj.dispatchStorage(
    storageKey,
    JSON.stringify([
      {
        url: signedUrlRun2,
        title: "Storage Synced HTML",
        faviconUrl: null,
        lastVisitedAt: 4000,
      },
    ]),
  );
  assert.equal(visitsStore.readBrowserRecentVisits(scopeKey)[0]?.url, sourceFileUrl);
  assert.equal(visitsStore.readBrowserRecentVisits(scopeKey)[0]?.title, "Storage Synced HTML");

  await visitsStore.clearBrowserRecentVisits();
});
