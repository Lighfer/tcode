import type { BrowserWindow, MessageBoxOptions } from "electron";
import type { Locale } from "@tcode/shared";

/** 确认框里“继续导出”按钮的下标；取消在 0 号，Esc 与关闭窗口都按取消处理。 */
const EXPORT_BUTTON_INDEX = 1;

/**
 * 构造导出日志前的内容确认框。
 *
 * 日志包里有完整的模型请求与回复原文，密钥字段会被替换，但对话文本不会，
 * 所以导出前要让用户知道包里有什么，规则见 export-logs.spec.md。
 */
export function buildExportLogsConfirmOptions(locale: Locale): MessageBoxOptions {
  if (locale === "zh-CN") {
    return {
      type: "info",
      buttons: ["取消", "继续导出"],
      defaultId: EXPORT_BUTTON_INDEX,
      cancelId: 0,
      noLink: true,
      title: "导出日志",
      message: "导出的日志包含对话内容",
      detail: [
        "日志包里有：",
        "· 最近会话的完整模型请求与回复原文，包括你发送的消息和系统提示词",
        "· 运行日志和配置等文本记录",
        "· 数据库、崩溃转储等非文本文件不会包含在日志包中",
        "",
        "密钥、令牌等凭据字段已替换为占位符，但对话文本不会被改写。",
        "把日志包发给他人之前，请先自行检查其中是否有不便外发的内容。",
      ].join("\n"),
    };
  }

  return {
    type: "info",
    buttons: ["Cancel", "Export"],
    defaultId: EXPORT_BUTTON_INDEX,
    cancelId: 0,
    noLink: true,
    title: "Export logs",
    message: "The exported logs contain conversation content",
    detail: [
      "The log package includes:",
      "· The full model requests and responses of recent sessions, including your messages and system prompts",
      "· Runtime logs and configuration text files",
      "· Non-text files such as databases and crash dumps are excluded",
      "",
      "Credential fields such as keys and tokens are replaced with a placeholder, but conversation text is not rewritten.",
      "Check the package for anything you should not share before sending it to others.",
    ].join("\n"),
  };
}

/**
 * 弹出原生确认框，返回用户是否选择继续导出。
 *
 * 有可用的父窗口时作为模态框挂在它上面；Electron 只在真正弹框时才加载，
 * 便于单元测试通过依赖注入替换整个确认步骤。
 */
export async function confirmExportLogs(options: {
  locale: Locale;
  parentWindow?: BrowserWindow | null;
}): Promise<boolean> {
  const { dialog } = await import("electron");
  const messageBoxOptions = buildExportLogsConfirmOptions(options.locale);
  const parentWindow =
    options.parentWindow && !options.parentWindow.isDestroyed() ? options.parentWindow : undefined;
  const { response } = parentWindow
    ? await dialog.showMessageBox(parentWindow, messageBoxOptions)
    : await dialog.showMessageBox(messageBoxOptions);
  return response === EXPORT_BUTTON_INDEX;
}
