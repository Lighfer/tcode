import { PlatformChannels, type WindowHostExitedEvent } from "@tcode/shared";

/** 通知窗口时需要的最小窗口形态；测试可以用替身，生产传入 `BrowserWindow`。 */
export interface HostExitNoticeWindow {
  isDestroyed(): boolean;
  webContents: {
    send(channel: string, payload: WindowHostExitedEvent): void;
  };
}

interface NotifyWindowHostExitParams {
  win: HostExitNoticeWindow;
  /** Host 进程标签，只用于日志定位。 */
  label: string;
  exitCode: number | null;
  /** 该进程是否由 Main 主动回收（窗口关闭、刷新重建、应用退出）。 */
  intentional: boolean;
  /**
   * 退出时该进程是否仍登记为窗口的本地服务。
   * 远程共享 Host 不登记在窗口映射里，它们的断开由远程会话关闭事件表达。
   */
  registeredAsWindowLocalHost: boolean;
  logger: {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
  };
}

/**
 * 窗口本地服务进程退出后，判定是否属于意外退出并通知该窗口的界面。
 *
 * 只有“仍登记为窗口本地服务、不是 Main 主动回收、窗口未销毁”三个条件同时成立才发送；
 * 事件只描述进程事实，不改动任务、会话或远程连接状态。
 * 窗口在判定与发送之间销毁会使 `send` 抛错，此时记录 warn 并返回 false，不向外抛出，
 * 避免 Host 退出回调自身再制造一次未捕获异常。
 *
 * @returns 是否已向界面发送通知
 */
export function notifyWindowHostExit(params: NotifyWindowHostExitParams): boolean {
  const { win, label, exitCode, intentional, registeredAsWindowLocalHost, logger } = params;

  if (!registeredAsWindowLocalHost || intentional) {
    return false;
  }

  if (win.isDestroyed()) {
    logger.info(
      `[desktop-host-exit] 窗口已销毁，不再通知本地服务退出: label=${label}, exitCode=${String(exitCode)}`,
    );
    return false;
  }

  logger.warn(
    `[desktop-host-exit] 窗口本地服务意外退出，通知界面: label=${label}, exitCode=${String(exitCode)}`,
  );

  try {
    win.webContents.send(PlatformChannels.WindowHostExited, { exitCode });
    return true;
  } catch (error) {
    logger.warn(
      `[desktop-host-exit] 通知界面本地服务退出失败: label=${label}, exitCode=${String(exitCode)}`,
      error,
    );
    return false;
  }
}
