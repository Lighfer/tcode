import { EMBEDDED_BROWSER_DESIGN_BRIDGE, EmbeddedBrowserWebviewChannels } from "@tcode/shared";

// 设计运行时页面 -> 宿主的隔离世界转发。仅接收同窗口发出的合法设计事件并在字节上限内透传给宿主。
type SendToHost = (channel: string, payload: unknown) => void;

const utf8 = new TextEncoder();

/** 合法时返回 events 数组，否则返回 null（来源非同窗口、缺少命名空间、结构无效或超出字节上限）。 */
export function readEmbeddedBrowserDesignMessage(
  event: Pick<MessageEvent, "data" | "source">,
  targetWindow: Window,
): unknown[] | null {
  if (event.source !== targetWindow) {
    return null;
  }
  const data: unknown = event.data;
  if (typeof data !== "object" || data === null) {
    return null;
  }
  const envelope = data as Record<string, unknown>;
  if (envelope[EMBEDDED_BROWSER_DESIGN_BRIDGE.messageKey] !== 1) {
    return null;
  }
  if (!Array.isArray(envelope.events) || envelope.events.length === 0) {
    return null;
  }
  let bytes: number;
  try {
    // 上限按 UTF-8 字节计，确保中文等多字节字符按实际体积约束。
    bytes = utf8.encode(JSON.stringify(envelope.events)).byteLength;
  } catch {
    return null;
  }
  return bytes <= EMBEDDED_BROWSER_DESIGN_BRIDGE.maxMessageBytes ? envelope.events : null;
}

/** 按键触发时判断真实目标是否为可编辑元素；composedPath 穿透 Shadow DOM 定位最内层控件。 */
function isEditableKeyTarget(event: KeyboardEvent): boolean {
  for (const node of event.composedPath()) {
    if (!(node instanceof Element)) {
      continue;
    }
    if (node instanceof HTMLElement && node.isContentEditable) {
      return true;
    }
    if (node.tagName === "INPUT" || node.tagName === "TEXTAREA" || node.tagName === "SELECT") {
      return true;
    }
  }
  return false;
}

/**
 * 页面上的 Cmd/Ctrl + Z（Shift 为重做）。仅接受浏览器真实派发（isTrusted）的非输入框快捷键，
 * 在捕获阶段拦截并交由宿主撤销状态，焦点位于输入框内时留给页面自身处理。
 */
export function readEmbeddedBrowserDesignUndoKey(event: KeyboardEvent): { redo: boolean } | null {
  if (!event.isTrusted || event.repeat || event.altKey) {
    return null;
  }
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") {
    return null;
  }
  return isEditableKeyTarget(event) ? null : { redo: event.shiftKey };
}

/** 安装嵌入式浏览器 Design 事件与撤销快捷键隔离世界桥接。 */
export function installEmbeddedBrowserDesignBridge(
  targetWindow: Window,
  sendToHost: SendToHost,
): () => void {
  const handleMessage = (event: MessageEvent): void => {
    const events = readEmbeddedBrowserDesignMessage(event, targetWindow);
    if (events) {
      sendToHost(EmbeddedBrowserWebviewChannels.DesignEvents, events);
    }
  };
  const handleKeyDown = (event: KeyboardEvent): void => {
    const undo = readEmbeddedBrowserDesignUndoKey(event);
    if (undo) {
      sendToHost(EmbeddedBrowserWebviewChannels.DesignUndoShortcut, undo);
    }
  };
  targetWindow.addEventListener("message", handleMessage);
  targetWindow.addEventListener("keydown", handleKeyDown, true);
  return () => {
    targetWindow.removeEventListener("message", handleMessage);
    targetWindow.removeEventListener("keydown", handleKeyDown, true);
  };
}
