import assert from "node:assert/strict";
import test from "node:test";
import { PlatformChannels } from "@tcode/shared";
import { notifyWindowHostExit, type HostExitNoticeWindow } from "./desktopHostExitNotice.js";

interface SentMessage {
  channel: string;
  payload: unknown;
}

function createWindow(options?: { destroyed?: boolean; sendError?: Error }): {
  win: HostExitNoticeWindow;
  sent: SentMessage[];
} {
  const sent: SentMessage[] = [];
  const win: HostExitNoticeWindow = {
    isDestroyed: () => options?.destroyed ?? false,
    webContents: {
      send: (channel, payload) => {
        if (options?.sendError) throw options.sendError;
        sent.push({ channel, payload });
      },
    },
  };

  return { win, sent };
}

function createLogger() {
  const infos: unknown[][] = [];
  const warns: unknown[][] = [];

  return {
    infos,
    warns,
    logger: {
      info: (...args: unknown[]) => void infos.push(args),
      warn: (...args: unknown[]) => void warns.push(args),
    },
  };
}

test("本地服务意外退出时向窗口发送一次退出事件，并记录 warn 日志", () => {
  const { win, sent } = createWindow();
  const { logger, warns } = createLogger();

  const notified = notifyWindowHostExit({
    win,
    label: "local-7",
    exitCode: 137,
    intentional: false,
    registeredAsWindowLocalHost: true,
    logger,
  });

  assert.equal(notified, true);
  assert.deepEqual(sent, [
    { channel: PlatformChannels.WindowHostExited, payload: { exitCode: 137 } },
  ]);
  assert.equal(warns.length, 1);
  assert.match(String(warns[0]?.[0]), /label=local-7, exitCode=137/);
});

test("Main 主动回收的进程退出不通知", () => {
  const { win, sent } = createWindow();
  const { logger } = createLogger();

  const notified = notifyWindowHostExit({
    win,
    label: "local-7:reload",
    exitCode: 0,
    intentional: true,
    registeredAsWindowLocalHost: true,
    logger,
  });

  assert.equal(notified, false);
  assert.deepEqual(sent, []);
});

test("未登记为窗口本地服务的 Host（远程共享 Host）退出不通知窗口", () => {
  const { win, sent } = createWindow();
  const { logger } = createLogger();

  const notified = notifyWindowHostExit({
    win,
    label: "remote-wsl-1",
    exitCode: 1,
    intentional: false,
    registeredAsWindowLocalHost: false,
    logger,
  });

  assert.equal(notified, false);
  assert.deepEqual(sent, []);
});

test("窗口已销毁时不发送，也不抛错", () => {
  const { win, sent } = createWindow({ destroyed: true });
  const { logger, infos } = createLogger();

  const notified = notifyWindowHostExit({
    win,
    label: "local-7",
    exitCode: 1,
    intentional: false,
    registeredAsWindowLocalHost: true,
    logger,
  });

  assert.equal(notified, false);
  assert.deepEqual(sent, []);
  assert.match(String(infos[0]?.[0]), /窗口已销毁/);
});

test("退出码缺失时仍通知，事件载荷携带 null", () => {
  const { win, sent } = createWindow();
  const { logger } = createLogger();

  notifyWindowHostExit({
    win,
    label: "local-7",
    exitCode: null,
    intentional: false,
    registeredAsWindowLocalHost: true,
    logger,
  });

  assert.deepEqual(sent, [
    { channel: PlatformChannels.WindowHostExited, payload: { exitCode: null } },
  ]);
});

test("发送时窗口已销毁导致 send 抛错：记录底层错误并返回 false", () => {
  const sendError = new Error("Object has been destroyed");
  const { win } = createWindow({ sendError });
  const { logger, warns } = createLogger();

  const notified = notifyWindowHostExit({
    win,
    label: "local-7",
    exitCode: 1,
    intentional: false,
    registeredAsWindowLocalHost: true,
    logger,
  });

  assert.equal(notified, false);
  assert.equal(warns.length, 2);
  assert.match(String(warns[1]?.[0]), /通知界面本地服务退出失败: label=local-7, exitCode=1/);
  assert.equal(warns[1]?.[1], sendError);
});
