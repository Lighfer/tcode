import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { WebPreferences } from "electron";
import { EMBEDDED_BROWSER_PARTITION } from "./embeddedBrowserPartition.js";
import { configureEmbeddedBrowserWebviewGuest } from "./embeddedBrowserWebviewPolicy.js";

function createWebPreferences(extra: Record<string, unknown> = {}): WebPreferences {
  return {
    preload: "/evil/preload.js",
    nodeIntegration: true,
    contextIsolation: false,
    sandbox: false,
    additionalArguments: ["--tcode-popup-session-storage=spoofed", "--keep=1"],
    ...extra,
  } as unknown as WebPreferences;
}

test("通用 webview 缺少或传入非内置浏览器 partition 时拒绝挂载并清理 webPreferences.partition", () => {
  for (const partition of [undefined, "", "persist:default", "temp:other"]) {
    const webPreferences = createWebPreferences({ partition: "persist:injected" });
    const params: Record<string, string> = {
      src: "https://example.com",
      webpreferences: "partition=persist:injected",
      ...(partition !== undefined ? { partition } : {}),
    };

    const decision = configureEmbeddedBrowserWebviewGuest({
      webPreferences,
      params,
      preloadPath: "/safe/dialogPreload.cjs",
      hostWebContentsId: 42,
      canAttachPopupSessionStorage: () => true,
      isAllowedUrl: () => true,
    });

    assert.deepEqual(decision, { ok: false, reason: "unexpected-partition" });
    assert.equal("partition" in webPreferences, false);
    assert.equal("webpreferences" in params, false);
  }
});

test("params.partition 匹配但 webPreferences.partition 被篡改时拒绝并清理", () => {
  const webPreferences = createWebPreferences({ partition: "persist:other" });
  const params: Record<string, string> = {
    src: "https://example.com",
    partition: EMBEDDED_BROWSER_PARTITION,
  };

  const decision = configureEmbeddedBrowserWebviewGuest({
    webPreferences,
    params,
    preloadPath: "/safe/dialogPreload.cjs",
    hostWebContentsId: 42,
    canAttachPopupSessionStorage: () => true,
    isAllowedUrl: () => true,
  });

  assert.deepEqual(decision, { ok: false, reason: "unexpected-webpreferences-partition" });
  assert.equal("partition" in webPreferences, false);
});

test("partition 校验通过后完成硬化并仅注入合法的 popup 继承参数", () => {
  const webPreferences = createWebPreferences({
    partition: EMBEDDED_BROWSER_PARTITION,
    tcodepopupinheritance: "transfer-123",
  });
  const params: Record<string, string> = {
    src: "https://intranet.corp/app",
    partition: EMBEDDED_BROWSER_PARTITION,
    preload: "/evil/preload.js",
    nodeintegration: "true",
    disablewebsecurity: "true",
  };

  const decision = configureEmbeddedBrowserWebviewGuest({
    webPreferences,
    params,
    preloadPath: "/safe/dialogPreload.cjs",
    hostWebContentsId: 7,
    canAttachPopupSessionStorage: (id, owner) => id === "transfer-123" && owner === 7,
    isAllowedUrl: (url) => url.startsWith("https://"),
  });

  assert.deepEqual(decision, { ok: true, popupSessionStorageTransferId: "transfer-123" });
  assert.equal(webPreferences.preload, "/safe/dialogPreload.cjs");
  assert.equal(webPreferences.contextIsolation, true);
  assert.equal(webPreferences.nodeIntegration, false);
  assert.equal(webPreferences.nodeIntegrationInSubFrames, true);
  assert.equal(webPreferences.sandbox, true);
  assert.equal((webPreferences as { partition?: unknown }).partition, EMBEDDED_BROWSER_PARTITION);
  assert.equal("tcodepopupinheritance" in webPreferences, false);
  assert.deepEqual(webPreferences.additionalArguments, [
    "--keep=1",
    "--tcode-popup-session-storage=transfer-123",
  ]);
  assert.equal(params.preload, undefined);
  assert.equal(params.nodeintegration, undefined);
  assert.equal(params.disablewebsecurity, undefined);
  assert.equal(params.nodeintegrationinsubframes, "true");
  assert.equal(params.allowpopups, "true");
});

test("非法 URL 即使 partition 匹配也被拦截并清理 partition", () => {
  const webPreferences = createWebPreferences({ partition: EMBEDDED_BROWSER_PARTITION });
  const params: Record<string, string> = {
    src: "file:///etc/passwd",
    partition: EMBEDDED_BROWSER_PARTITION,
  };

  const decision = configureEmbeddedBrowserWebviewGuest({
    webPreferences,
    params,
    preloadPath: "/safe/dialogPreload.cjs",
    hostWebContentsId: 7,
    canAttachPopupSessionStorage: () => false,
    isAllowedUrl: (url) => url.startsWith("https://"),
  });

  assert.deepEqual(decision, { ok: false, reason: "unsupported-url" });
  assert.equal("partition" in webPreferences, false);
});

test("初始未带 webPreferences.partition 时通过 params.partition 校验并显式锁定", () => {
  const webPreferences = createWebPreferences();
  const params: Record<string, string> = {
    src: "https://intranet.corp/app",
    partition: EMBEDDED_BROWSER_PARTITION,
  };

  const decision = configureEmbeddedBrowserWebviewGuest({
    webPreferences,
    params,
    preloadPath: "/safe/dialogPreload.cjs",
    hostWebContentsId: 7,
    canAttachPopupSessionStorage: () => false,
    isAllowedUrl: (url) => url.startsWith("https://"),
  });

  assert.deepEqual(decision, { ok: true, popupSessionStorageTransferId: undefined });
  assert.equal((webPreferences as { partition?: unknown }).partition, EMBEDDED_BROWSER_PARTITION);
});

test("desktopWindowChrome 在 will-attach-webview 分支调用通用 partition 校验并阻止异常挂载", async () => {
  const source = await readFile(new URL("./desktopWindowChrome.ts", import.meta.url), "utf8");
  assert.match(source, /configureEmbeddedBrowserWebviewGuest\(/);
  assert.match(source, /if \(!decision\.ok\) \{[\s\S]*event\.preventDefault\(\);[\s\S]*return;/);
});
