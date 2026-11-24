import { useCallback, useEffect, useRef } from "react";
import { EMBEDDED_BROWSER_DESIGN_BRIDGE, EmbeddedBrowserWebviewChannels } from "@tcode/shared";
import {
  buildDesignPageSignalsScript,
  buildDesignRuntimeCommandScript,
  buildDesignRuntimeInstallScript,
  parseDesignPageInfo,
  parseDesignPageSignals,
  parseDesignRuntimeEvents,
  parseDesignRuntimeReply,
  type DesignPageInfo,
  type DesignPageSignals,
  type DesignRuntimeCommand,
  type DesignRuntimeEvent,
} from "@tcode/design-runtime";
import { logger } from "@/logger.js";

export type DesignRuntimeWebview = Pick<
  ElectronWebviewTag,
  "executeJavaScript" | "addEventListener" | "removeEventListener" | "getURL"
>;

function evaluate(webview: DesignRuntimeWebview, code: string): Promise<unknown> {
  try {
    return webview.executeJavaScript(code);
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function readUrl(webview: DesignRuntimeWebview): string | null {
  try {
    return webview.getURL();
  } catch {
    return null;
  }
}

/** 宿主与内置浏览器页面的设计运行时消息桥接。 */
export function useBrowserDesignRuntime({
  active,
  onEvent,
  onInstalled,
  onSignals,
  probeEnabled,
  webview,
  webviewGeneration,
}: {
  active: boolean;
  onEvent: (event: DesignRuntimeEvent) => void;
  onInstalled: (info: DesignPageInfo) => void;
  onSignals: (signals: DesignPageSignals, pageUrl: string) => void;
  probeEnabled: boolean;
  webview: DesignRuntimeWebview | null;
  webviewGeneration: number;
}) {
  const webviewRef = useRef(webview);
  webviewRef.current = webview;
  const callbacks = useRef({ onEvent, onInstalled, onSignals });
  callbacks.current = { onEvent, onInstalled, onSignals };

  const run = useCallback(async (command: DesignRuntimeCommand): Promise<unknown> => {
    const target = webviewRef.current;
    if (!target) return null;
    try {
      const reply = parseDesignRuntimeReply(
        await evaluate(target, buildDesignRuntimeCommandScript(command)),
      );
      return reply.ok ? reply.result : null;
    } catch (error) {
      logger.debug("[BrowserDesign] 设计运行时命令失败", {
        command: command.type,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }, []);

  useEffect(() => {
    if (!probeEnabled || !webview) return;
    let disposed = false;
    const probe = () => {
      void evaluate(webview, buildDesignPageSignalsScript())
        .then((value) => {
          const signals = parseDesignPageSignals(value);
          const url = readUrl(webview);
          if (!disposed && signals && url !== null) callbacks.current.onSignals(signals, url);
        })
        .catch(() => undefined);
    };
    webview.addEventListener("dom-ready", probe);
    webview.addEventListener("did-stop-loading", probe);
    probe();
    return () => {
      disposed = true;
      webview.removeEventListener("dom-ready", probe);
      webview.removeEventListener("did-stop-loading", probe);
    };
  }, [probeEnabled, webview, webviewGeneration]);

  useEffect(() => {
    if (!active || !webview) return;
    let disposed = false;
    let generation = 0;
    const install = () => {
      generation += 1;
      const current = generation;
      void evaluate(
        webview,
        buildDesignRuntimeInstallScript(EMBEDDED_BROWSER_DESIGN_BRIDGE.messageKey),
      )
        .then((value) => {
          const reply = parseDesignRuntimeReply(value);
          const info = reply.ok ? parseDesignPageInfo(reply.result) : null;
          if (!disposed && current === generation && info) callbacks.current.onInstalled(info);
        })
        .catch((error: unknown) => {
          logger.debug("[BrowserDesign] 设计运行时注入失败", {
            error: error instanceof Error ? error.message : String(error),
          });
        });
    };
    const handleIpcMessage = (event: ElectronWebviewIpcMessageEvent) => {
      if (event.channel !== EmbeddedBrowserWebviewChannels.DesignEvents) return;
      for (const designEvent of parseDesignRuntimeEvents(event.args[0])) {
        callbacks.current.onEvent(designEvent);
      }
    };
    webview.addEventListener("dom-ready", install);
    webview.addEventListener("ipc-message", handleIpcMessage);
    install();
    return () => {
      disposed = true;
      webview.removeEventListener("dom-ready", install);
      webview.removeEventListener("ipc-message", handleIpcMessage);
      void evaluate(webview, buildDesignRuntimeCommandScript({ type: "dispose" })).catch(
        () => undefined,
      );
    };
  }, [active, webview, webviewGeneration]);

  return { run };
}
