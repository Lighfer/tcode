import { contextBridge, ipcRenderer } from "electron";
import { PlatformChannels } from "@tcode/shared";

/** 保留链接明确或隐式的断开来源关系，不把独立链接错误恢复成带登录会话的派生页。 */
export function installEmbeddedBrowserPopupOpenerPolicy(): void {
  window.addEventListener("click", (event) => {
    if (event.defaultPrevented) return;
    const link = event
      .composedPath()
      .find((entry): entry is HTMLAnchorElement => entry instanceof HTMLAnchorElement);
    if (!link) return;
    const target = link.target.toLowerCase();
    if (!target || ["_self", "_top", "_parent"].includes(target)) return;
    const excludesOpener =
      link.relList.contains("noopener") ||
      link.relList.contains("noreferrer") ||
      (target === "_blank" && !link.relList.contains("opener"));
    if (!excludesOpener) return;
    try {
      const policyId: unknown = ipcRenderer.sendSync(
        PlatformChannels.EmbeddedBrowserPopupOpenerPolicy,
        { kind: "mark", targetUrl: link.href },
      );
      if (typeof policyId !== "string") return;
      // 链接默认行为发生在本次事件内；随后立即释放未消费的标记，不改变网页点击处理。
      setTimeout(() => {
        try {
          ipcRenderer.sendSync(PlatformChannels.EmbeddedBrowserPopupOpenerPolicy, {
            kind: "clear",
            policyId,
          });
        } catch {
          /* guest 关闭时无需保留本次链接标记。 */
        }
      }, 0);
    } catch {
      // main 已关闭时不阻止链接本身的默认行为。
    }
  });
}

/**
 * 派生页在第一次同源文档的页面脚本前恢复会话；空白 bootstrap 与子 frame 均不领取。
 * 创建参数仅含一次性标识，真实键值通过同步 IPC 留在可信 main/preload 边界内。
 */
export function inheritEmbeddedBrowserPopupSessionStorage(): void {
  if (!process.isMainFrame) return;
  if (location.protocol !== "http:" && location.protocol !== "https:") return;
  const prefix = "--tcode-popup-session-storage=";
  const transferId = process.argv
    .find((argument) => argument.startsWith(prefix))
    ?.slice(prefix.length);
  if (!transferId) return;
  try {
    const seed: unknown = ipcRenderer.sendSync(
      PlatformChannels.EmbeddedBrowserPopupSessionStorage,
      {
        transferId,
      },
    );
    if (!seed || typeof seed !== "object") return;
    const candidate = seed as { origin?: unknown; entries?: unknown };
    if (candidate.origin !== location.origin || !Array.isArray(candidate.entries)) return;
    const entries = candidate.entries;
    if (
      !entries.every(
        (entry) =>
          Array.isArray(entry) &&
          entry.length === 2 &&
          entry.every((value) => typeof value === "string"),
      )
    )
      return;
    // executeInMainWorld 同步执行，不依赖 DOMContentLoaded，避免目标系统先判定未登录。
    contextBridge.executeInMainWorld({
      func: (origin: string, values: [string, string][]) => {
        if (location.origin !== origin) return;
        for (const [key, value] of values) sessionStorage.setItem(key, value);
      },
      args: [location.origin, entries as [string, string][]],
    });
  } catch {
    // 存储被禁用或宿主已关闭时，保持网页原来的登录检查行为，不反复覆盖网页状态。
  }
}
