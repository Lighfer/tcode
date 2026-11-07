import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import type { IntlInstance } from "../src/i18n/IntlProvider.js";
import { resolveExportLogsErrorMessage } from "../src/lib/exportLogsAction.js";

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

test("用户在确认框取消导出时不提示任何错误", () => {
  const message = resolveExportLogsErrorMessage(
    { success: false, cancelled: true },
    createIntl(zhCN),
  );

  assert.equal(message, null);
});

test("导出成功时不提示错误", () => {
  const message = resolveExportLogsErrorMessage(
    { success: true, path: "C:\\export\\tcode-logs.zip" },
    createIntl(zhCN),
  );

  assert.equal(message, null);
});

test("导出失败时给出带原因的提示，缺少原因时写“unknown”", () => {
  const withReason = resolveExportLogsErrorMessage(
    { success: false, error: "磁盘空间不足" },
    createIntl(zhCN),
  );
  const withoutReason = resolveExportLogsErrorMessage({ success: false }, createIntl(zhCN));

  assert.match(withReason ?? "", /磁盘空间不足/);
  assert.match(withoutReason ?? "", /unknown/);
});

test("取消优先于失败：同时带 cancelled 与 error 时仍不提示", () => {
  const message = resolveExportLogsErrorMessage(
    { success: false, cancelled: true, error: "不应展示" },
    createIntl(enUS),
  );

  assert.equal(message, null);
});
