import { useEffect } from "react";
import type { WindowHostExitedEvent } from "@tcode/shared";
import { toast, type ToastOptions } from "@/components/ui/toast.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { type IntlInstance, useTCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";

/** 一个窗口的本地服务只会退出一次；稳定键保证事件重复到达时只保留一条提示。 */
export const WINDOW_HOST_EXITED_TOAST_KEY = "window-host-exited";

/**
 * 构造“本地服务已退出”的常驻提示。
 *
 * 本地服务不会自行恢复，所以提示不自动消失；“重启本地服务”重新加载窗口，
 * 由 Main 的页面就绪流程创建新的本地服务，未提交的输入草稿会随页面一起丢失，文案如实说明。
 */
export function buildWindowHostExitedToast(params: {
  intl: IntlInstance;
  event: WindowHostExitedEvent;
  reloadWindow: () => void;
}): { message: string; options: ToastOptions } {
  const { intl, event, reloadWindow } = params;
  const exitCode =
    event.exitCode === null
      ? intl.formatMessage({ id: "windowHost.exited.unknownExitCode" })
      : String(event.exitCode);
  const title = intl.formatMessage({ id: "windowHost.exited.title" });
  const description = intl.formatMessage({ id: "windowHost.exited.description" }, { exitCode });

  return {
    // Toast 以首个换行拆分标题与正文。
    message: `${title}\n${description}`,
    options: {
      variant: "warning",
      durationMs: 0,
      dedupeKey: WINDOW_HOST_EXITED_TOAST_KEY,
      actionLabel: intl.formatMessage({ id: "windowHost.exited.restart" }),
      onAction: reloadWindow,
      dismissible: true,
      dismissLabel: intl.formatMessage({ id: "windowHost.exited.dismiss" }),
    },
  };
}

/**
 * 订阅 Main 发来的窗口本地服务退出事件并显示常驻提示。
 * 只有 Desktop 平台实现该事件；Web 平台没有窗口本地服务，不订阅也不显示。
 */
export function WindowHostExitNoticeAttachment(): null {
  const platform = usePlatform();
  const { intl } = useTCodeIntl();

  useEffect(() => {
    if (!platform.onWindowHostExited) {
      return;
    }

    return platform.onWindowHostExited((event) => {
      logger.warn("[WindowHostExitNotice] 窗口本地服务意外退出，显示常驻提示", {
        exitCode: event.exitCode,
      });
      const { message, options } = buildWindowHostExitedToast({
        intl,
        event,
        reloadWindow: () => window.location.reload(),
      });
      toast(message, options);
    });
  }, [intl, platform]);

  return null;
}
