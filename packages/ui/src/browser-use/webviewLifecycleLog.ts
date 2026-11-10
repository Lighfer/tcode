import { logger } from "@/logger.js";

/**
 * `<webview>` 生命周期的生产日志。
 *
 * guest 带着 CDP 被销毁会让主进程原生崩溃，而销毁 guest 的往往是 Renderer 卸载 `<webview>` 节点，
 * Main 一侧只能看到 destroyed，无法判断是谁卸载的。这里的日志必须走 `logger.lifecycle`：
 * 生产构建里 `logger.debug/info/warn/error` 都是 no-op，只有 lifecycle 经桌面桥写入主日志，崩溃后才有证据可查。
 *
 * 日志里只带排查需要的标识（browserKey、generation、webContentsId），不带 workspace、session 指纹，
 * 也不带页面 URL。
 */

/** 最近一次向 Main 上报的 guest；只保留 id 与 active。 */
export interface ReportedGuestSnapshot {
  active: boolean;
  webContentsId: number;
}

export interface WebviewLifecycleContext {
  browserKey: string;
  /** 受控重建 `<webview>` 时递增的代际；用来区分换代重建与整树卸载。 */
  generation: number;
  hasNavigated: boolean;
  guestReported: ReportedGuestSnapshot | null;
}

/** 节点离开 DOM 的触发点：ref 回调收到 null、组件卸载、shouldMountWebview 由真变假。 */
export type WebviewTeardownTrigger = "component-unmount" | "ref-null" | "should-mount-flip";

/** `<webview>` 标签转发的 guest 事件：页面自行请求关闭（close）与 WebContents 已销毁（destroyed）。 */
export type WebviewGuestEventName = "close" | "destroyed";

export interface GuestRendererGoneDetails {
  reason: string;
  exitCode: number;
}

const GUEST_EVENT_MESSAGES: Record<WebviewGuestEventName, string> = {
  close: "[browser-use] webview 收到 guest close 事件（页面请求自行关闭）",
  destroyed: "[browser-use] webview 收到 guest destroyed 事件（guest 已销毁）",
};

/** 组装日志上下文；reported 可能带有指纹等额外字段，这里显式只取需要的两个。 */
export function createWebviewLifecycleContext(
  probe: { browserKey: string; generation: number; hasNavigated: boolean },
  reported: ReportedGuestSnapshot | null,
): WebviewLifecycleContext {
  return {
    browserKey: probe.browserKey,
    generation: probe.generation,
    hasNavigated: probe.hasNavigated,
    guestReported: reported
      ? { active: reported.active, webContentsId: reported.webContentsId }
      : null,
  };
}

export function logWebviewTeardown(
  context: WebviewLifecycleContext,
  trigger: WebviewTeardownTrigger,
): void {
  logger.lifecycle.info("[browser-use] webview 节点离开 DOM（guest 将被销毁）", {
    ...context,
    trigger,
  });
}

export function logWebviewGuestEvent(
  context: WebviewLifecycleContext,
  event: WebviewGuestEventName,
): void {
  logger.lifecycle.info(GUEST_EVENT_MESSAGES[event], context);
}

export function logWebviewRendererGoneUnrecoverable(
  context: WebviewLifecycleContext,
  details: GuestRendererGoneDetails,
): void {
  logger.lifecycle.warn("[browser-use] guest renderer 异常退出且不可自动恢复", {
    ...context,
    reason: details.reason,
    exitCode: details.exitCode,
  });
}

/** hasRecoveryUrl 只表示是否有可恢复的最近 URL，不记录 URL 本身。 */
export function logWebviewRendererGoneRebuilding(
  context: WebviewLifecycleContext,
  details: GuestRendererGoneDetails,
  hasRecoveryUrl: boolean,
): void {
  logger.lifecycle.warn("[browser-use] guest renderer 异常退出，原位重建并恢复最近 URL", {
    ...context,
    reason: details.reason,
    exitCode: details.exitCode,
    hasRecoveryUrl,
  });
}
