import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { logger } from "../src/logger.js";
import {
  createWebviewLifecycleContext,
  logWebviewGuestEvent,
  logWebviewRendererGoneRebuilding,
  logWebviewRendererGoneUnrecoverable,
  logWebviewTeardown,
  type WebviewLifecycleContext,
  type WebviewTeardownTrigger,
} from "../src/browser-use/webviewLifecycleLog.js";

type BridgeEntry = { level: string; args: unknown[] };

const originalNodeEnv = process.env.NODE_ENV;
let bridgeEntries: BridgeEntry[] = [];

/** 线上形态：生产构建，桌面桥 window.tcode.log 把 renderer 日志转给 Main 落盘。 */
beforeEach(() => {
  bridgeEntries = [];
  process.env.NODE_ENV = "production";
  (globalThis as { window?: unknown }).window = {
    tcode: {
      log: (level: string, args: unknown[]) => {
        bridgeEntries.push({ level, args });
      },
    },
  };
});

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  delete (globalThis as { window?: unknown }).window;
});

function createContext(): WebviewLifecycleContext {
  return createWebviewLifecycleContext(
    {
      browserKey: "iab-tab:b5aa5a30-3af9-496a-b484-2e87471bc637",
      generation: 2,
      hasNavigated: true,
    },
    { active: true, webContentsId: 8 },
  );
}

test("生产构建下 logger.info 不写主日志，所以销毁归因必须走 logger.lifecycle", () => {
  logger.info("[browser-use] webview 节点离开 DOM（guest 将被销毁）", { trigger: "ref-null" });

  assert.deepEqual(bridgeEntries, []);
});

test("生产构建下节点离开 DOM 经 lifecycle 写入主日志，三种触发点都带 trigger", () => {
  const triggers: WebviewTeardownTrigger[] = ["ref-null", "component-unmount", "should-mount-flip"];

  for (const trigger of triggers) {
    logWebviewTeardown(createContext(), trigger);
  }

  assert.deepEqual(
    bridgeEntries,
    triggers.map((trigger) => ({
      level: "info",
      args: [
        "[browser-use] webview 节点离开 DOM（guest 将被销毁）",
        {
          browserKey: "iab-tab:b5aa5a30-3af9-496a-b484-2e87471bc637",
          generation: 2,
          hasNavigated: true,
          guestReported: { active: true, webContentsId: 8 },
          trigger,
        },
      ],
    })),
  );
});

test("生产构建下 guest 的 close 与 destroyed 事件各写一行，文案可区分", () => {
  logWebviewGuestEvent(createContext(), "close");
  logWebviewGuestEvent(createContext(), "destroyed");

  const context = {
    browserKey: "iab-tab:b5aa5a30-3af9-496a-b484-2e87471bc637",
    generation: 2,
    hasNavigated: true,
    guestReported: { active: true, webContentsId: 8 },
  };
  assert.deepEqual(bridgeEntries, [
    {
      level: "info",
      args: ["[browser-use] webview 收到 guest close 事件（页面请求自行关闭）", context],
    },
    {
      level: "info",
      args: ["[browser-use] webview 收到 guest destroyed 事件（guest 已销毁）", context],
    },
  ]);
});

test("生产构建下 guest renderer 退出以 warn 写入主日志，重建时只记录是否有可恢复 URL", () => {
  logWebviewRendererGoneUnrecoverable(createContext(), { reason: "launch-failed", exitCode: 18 });
  logWebviewRendererGoneRebuilding(createContext(), { reason: "oom", exitCode: -536870904 }, true);

  const baseContext = {
    browserKey: "iab-tab:b5aa5a30-3af9-496a-b484-2e87471bc637",
    generation: 2,
    hasNavigated: true,
    guestReported: { active: true, webContentsId: 8 },
  };
  assert.deepEqual(bridgeEntries, [
    {
      level: "warn",
      args: [
        "[browser-use] guest renderer 异常退出且不可自动恢复",
        { ...baseContext, reason: "launch-failed", exitCode: 18 },
      ],
    },
    {
      level: "warn",
      args: [
        "[browser-use] guest renderer 异常退出，原位重建并恢复最近 URL",
        { ...baseContext, reason: "oom", exitCode: -536870904, hasRecoveryUrl: true },
      ],
    },
  ]);
});

test("日志上下文只保留 webContentsId 与 active，不带 workspace、session 指纹", () => {
  const reportedWithFingerprint = {
    active: false,
    webContentsId: 47,
    scopeFingerprint: '{"workspaceKey":"E:\\\\workspace\\\\demo","sessionId":"session_1"}',
  };

  assert.deepEqual(
    createWebviewLifecycleContext(
      { browserKey: "browser:8a81f975", generation: 0, hasNavigated: false },
      reportedWithFingerprint,
    ),
    {
      browserKey: "browser:8a81f975",
      generation: 0,
      hasNavigated: false,
      guestReported: { active: false, webContentsId: 47 },
    },
  );
});

test("尚未上报过 guest 时 guestReported 为 null", () => {
  assert.deepEqual(
    createWebviewLifecycleContext(
      { browserKey: "browser:8a81f975", generation: 1, hasNavigated: false },
      null,
    ).guestReported,
    null,
  );
});
