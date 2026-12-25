import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { IPlatformService } from "@tcode/shared";
import { PlatformProvider } from "../src/hooks/usePlatform.tsx";
import { useFileContextActions } from "../src/hooks/useFileContextActions.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import {
  getFileManagerLabel,
  getSystemFileLocatorEditorId,
} from "../src/workspace-file-tree/helpers.js";

function withMockNavigator(userAgent: string, run: () => Promise<void> | void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent },
  });
  return Promise.resolve(run()).finally(() => {
    if (previous) Object.defineProperty(globalThis, "navigator", previous);
    else delete (globalThis as { navigator?: unknown }).navigator;
  });
}

function captureFileActions(
  platform: Pick<IPlatformService, "openInEditor" | "openInFileManager">,
  options: Parameters<typeof useFileContextActions>[0],
) {
  let captured: ReturnType<typeof useFileContextActions> | null = null;
  function Probe() {
    captured = useFileContextActions(options);
    return null;
  }
  renderToStaticMarkup(
    createElement(
      PlatformProvider,
      { platform: platform as unknown as IPlatformService },
      createElement(TCodeIntlProvider, { initialLocale: "zh-CN" }, createElement(Probe)),
    ),
  );
  assert.ok(captured, "未能捕获 useFileContextActions 返回值");
  return captured as ReturnType<typeof useFileContextActions>;
}

test("Windows 与 macOS 按平台选择系统文件定位器及右键菜单文案", async () => {
  await withMockNavigator("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", () => {
    assert.equal(getSystemFileLocatorEditorId(), "explorer");
    assert.equal(
      getFileManagerLabel({ formatMessage: ({ id }) => id }),
      "appHeader.openInFileExplorer",
    );
  });

  await withMockNavigator("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", () => {
    assert.equal(getSystemFileLocatorEditorId(), "finder");
    assert.equal(getFileManagerLabel({ formatMessage: ({ id }) => id }), "appHeader.openInFinder");
  });
});

test("第 17 条文件定位：桌面端优先经 openInEditor 定位文件，失败时回退 openInFileManager，Web 端安全禁能", async () => {
  const editorCalls: unknown[][] = [];
  const dirCalls: string[] = [];

  await withMockNavigator("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", async () => {
    const desktopActions = captureFileActions(
      {
        openInEditor: async (...args) => {
          editorCalls.push(args);
          return { success: true };
        },
        openInFileManager: async (path) => {
          dirCalls.push(path);
          return { success: true };
        },
      },
      { canOpenLocalFileManager: true },
    );

    assert.equal(desktopActions.canRevealInFileManager({ path: "C:\\repo\\a.md" }), true);
    await desktopActions.revealFileInFileManager({ path: "C:\\repo\\a.md", kind: "file" });
    assert.deepEqual(editorCalls, [["explorer", "C:\\repo\\a.md", { pathKind: "file" }]]);
    assert.deepEqual(dirCalls, []);

    const fallbackActions = captureFileActions(
      {
        openInEditor: async () => ({ success: false, error: "explorer failed" }),
        openInFileManager: async (path) => {
          dirCalls.push(path);
          return { success: true };
        },
      },
      { canOpenLocalFileManager: true },
    );
    await fallbackActions.revealFileInFileManager({ path: "C:\\repo\\sub\\b.txt", kind: "file" });
    assert.deepEqual(dirCalls, ["C:\\repo\\sub"]);

    const webActions = captureFileActions(
      {
        openInEditor: async () => ({ success: true }),
        openInFileManager: async () => ({ success: true }),
      },
      { canOpenLocalFileManager: false },
    );
    assert.equal(webActions.canRevealInFileManager({ path: "C:\\repo\\a.md" }), false);
    await webActions.revealFileInFileManager({ path: "C:\\repo\\a.md", kind: "file" });
  });
});

test("message.tsx 与 OpenSplitButton.tsx 均接入 revealFileInFileManager 且不直接访问 window.tcode", () => {
  const messageSource = readFileSync("packages/ui/src/components/ai-elements/message.tsx", "utf8");
  const splitButtonSource = readFileSync("packages/ui/src/OpenSplitButton.tsx", "utf8");

  assert.match(messageSource, /fileActions\.revealFileInFileManager\(\{\s*path:\s*fileLink\.path/u);
  assert.match(
    messageSource,
    /kind:\s*\(pathKind \?\? fileLink\.pathKind\) === "directory" \? "directory" : "file"/u,
  );
  assert.match(
    splitButtonSource,
    /fileActions\.revealFileInFileManager\(\{\s*path:\s*revealPath,\s*kind:\s*"file"\s*\}\)/u,
  );
  assert.doesNotMatch(messageSource, /window\.tcode/u);
  assert.doesNotMatch(splitButtonSource, /window\.tcode/u);
});
