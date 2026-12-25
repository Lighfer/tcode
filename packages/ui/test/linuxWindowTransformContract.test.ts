import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import type { DesktopWindowChromeState, IPlatformService } from "@tcode/shared";
import { DesktopWindowFrame } from "../src/DesktopWindowFrame.js";
import { useAppChromeState } from "../src/app-shell/useAppChromeState.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");

test("Linux 外壳渲染 transforming clip-path 与 maximized 去圆角类名", () => {
  const markup = renderToStaticMarkup(
    createElement(
      DesktopWindowFrame,
      { title: "", isDesktop: true, isMacDesktop: false, isWindowsDesktop: false },
      "content",
    ),
  );

  assert.match(markup, /platform-linux-window-transforming:\[clip-path:inset\(0_round_20px\)\]/);
  assert.match(markup, /platform-linux-window-maximized:rounded-none/);
});

test("renderer CSS 契约：最大化时抑制 transforming clip-path", async () => {
  const styles = await readFile(join(UI_SRC_DIR, "styles.css"), "utf8");

  assert.match(
    styles,
    /@custom-variant platform-linux-window-transforming[^\n]*\.window-transforming:not\(\.window-maximized\)/,
  );
  assert.match(
    styles,
    /@custom-variant platform-linux-window-maximized[^\n]*\.platform-linux-desktop\.window-maximized/,
  );
});

test("useAppChromeState 按主进程状态切换 window-transforming / window-maximized 类并清理", async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>');
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Event: globalThis.Event,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    actEnvironment: (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Event: dom.window.Event,
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: dom.window.navigator,
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  let emitChromeState: ((state: DesktopWindowChromeState) => void) | undefined;
  const initialState: DesktopWindowChromeState = {
    isMaximized: false,
    isTransforming: true,
    macOSMajorVersion: null,
    supportsNativeRoundedCorners: false,
  };
  const platform = {
    getDesktopWindowChromeState: async () => initialState,
    onDesktopWindowChromeStateChanged: (handler: (state: DesktopWindowChromeState) => void) => {
      emitChromeState = handler;
      return () => {
        emitChromeState = undefined;
      };
    },
  } as unknown as IPlatformService;

  function Probe() {
    useAppChromeState({
      isDesktop: true,
      isMacDesktop: false,
      isWindowsDesktop: false,
      platform,
      workspaceAbsPath: "/workspace",
    });
    return null;
  }

  const container = dom.window.document.getElementById("root");
  assert.ok(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        createElement(TCodeIntlProvider, { initialLocale: "zh-CN" }, createElement(Probe)),
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    assert.equal(
      dom.window.document.documentElement.classList.contains("window-transforming"),
      true,
    );
    assert.equal(dom.window.document.documentElement.classList.contains("window-maximized"), false);

    await act(async () => {
      emitChromeState?.({
        ...initialState,
        isMaximized: true,
        isTransforming: true,
      });
    });

    assert.equal(
      dom.window.document.documentElement.classList.contains("window-transforming"),
      true,
    );
    assert.equal(dom.window.document.documentElement.classList.contains("window-maximized"), true);

    await act(async () => {
      emitChromeState?.({
        ...initialState,
        isMaximized: true,
        isTransforming: false,
      });
    });
    assert.equal(
      dom.window.document.documentElement.classList.contains("window-transforming"),
      false,
    );
    assert.equal(dom.window.document.documentElement.classList.contains("window-maximized"), true);
  } finally {
    await act(async () => {
      root.unmount();
    });
    assert.equal(
      dom.window.document.documentElement.classList.contains("window-transforming"),
      false,
    );
    assert.equal(dom.window.document.documentElement.classList.contains("window-maximized"), false);
    if (previous.window) Object.assign(globalThis, { window: previous.window });
    else delete (globalThis as { window?: unknown }).window;
    if (previous.document) Object.assign(globalThis, { document: previous.document });
    else delete (globalThis as { document?: unknown }).document;
    if (previous.HTMLElement) Object.assign(globalThis, { HTMLElement: previous.HTMLElement });
    else delete (globalThis as { HTMLElement?: unknown }).HTMLElement;
    if (previous.Event) Object.assign(globalThis, { Event: previous.Event });
    else delete (globalThis as { Event?: unknown }).Event;
    if (previous.navigator) Object.defineProperty(globalThis, "navigator", previous.navigator);
    else delete (globalThis as { navigator?: unknown }).navigator;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      previous.actEnvironment;
    dom.window.close();
  }
});
