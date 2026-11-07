import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import type { IntlInstance } from "../src/i18n/IntlProvider.js";
import {
  WINDOW_HOST_EXITED_TOAST_KEY,
  buildWindowHostExitedToast,
} from "../src/root/WindowHostExitNoticeAttachment.js";

function createIntl(messages: Record<string, string>): IntlInstance {
  return {
    formatMessage({ id }, values) {
      let message = messages[id] ?? id;
      for (const [key, value] of Object.entries(values ?? {})) {
        message = message.replaceAll(`{${key}}`, String(value));
      }
      return message;
    },
  };
}

test("提示常驻、可关闭，并以稳定键去重", () => {
  const { options } = buildWindowHostExitedToast({
    intl: createIntl(zhCN),
    event: { exitCode: 137 },
    reloadWindow: () => {},
  });

  assert.equal(options.variant, "warning");
  assert.equal(options.durationMs, 0);
  assert.equal(options.dismissible, true);
  assert.equal(options.dedupeKey, WINDOW_HOST_EXITED_TOAST_KEY);
  assert.equal(options.actionLabel, "重启本地服务");
  assert.equal(options.dismissLabel, "关闭提示");
});

test("提示正文包含退出码，并如实说明重启会丢失未发送的输入", () => {
  const { message } = buildWindowHostExitedToast({
    intl: createIntl(zhCN),
    event: { exitCode: 137 },
    reloadWindow: () => {},
  });

  const [title, ...bodyLines] = message.split("\n");
  assert.equal(title, "本地服务已退出");
  assert.match(bodyLines.join("\n"), /退出码 137/);
  assert.match(bodyLines.join("\n"), /尚未发送的输入内容可能丢失/);
});

test("退出码缺失时显示“未知”而不是 null", () => {
  const { message } = buildWindowHostExitedToast({
    intl: createIntl(zhCN),
    event: { exitCode: null },
    reloadWindow: () => {},
  });

  assert.match(message, /退出码 未知/);
  assert.doesNotMatch(message, /null/);
});

test("点击“重启本地服务”调用重新加载窗口的回调", () => {
  let reloadCount = 0;
  const { options } = buildWindowHostExitedToast({
    intl: createIntl(zhCN),
    event: { exitCode: 1 },
    reloadWindow: () => {
      reloadCount += 1;
    },
  });

  options.onAction?.();

  assert.equal(reloadCount, 1);
});

test("中英文文案齐全，英文提示同样包含退出码", () => {
  for (const messages of [zhCN, enUS] as Array<Record<string, string>>) {
    for (const id of [
      "windowHost.exited.title",
      "windowHost.exited.description",
      "windowHost.exited.unknownExitCode",
      "windowHost.exited.restart",
      "windowHost.exited.dismiss",
    ]) {
      assert.ok(messages[id], `缺少文案: ${id}`);
    }
  }

  const { message } = buildWindowHostExitedToast({
    intl: createIntl(enUS),
    event: { exitCode: 9 },
    reloadWindow: () => {},
  });

  assert.match(message, /exit code 9/);
});
