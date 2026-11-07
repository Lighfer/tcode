import assert from "node:assert/strict";
import test from "node:test";
import {
  CONFIG_BACKUP_DECRYPT_ERROR_CODE,
  CONFIG_BACKUP_INVALID_PACKAGE_ERROR_CODE,
  CONFIG_BACKUP_PASSPHRASE_TOO_SHORT_ERROR_CODE,
} from "@tcode/shared";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { resolveConfigBackupErrorDescription } from "../src/settings/configBackupErrorMessage.js";

function codedError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

/** 与界面一致的占位符替换，足以覆盖 {min}。 */
const formatZh = (id: string, values?: Record<string, string | number>) =>
  (zhCN[id] ?? id).replace(/\{(\w+)\}/gu, (_, key: string) => String(values?.[key] ?? ""));

test("解密失败显示中文说明，不夹带英文原文", () => {
  const description = resolveConfigBackupErrorDescription(
    codedError(CONFIG_BACKUP_DECRYPT_ERROR_CODE, "Failed to decrypt backup package"),
    formatZh,
  );
  assert.equal(description, zhCN["settings.configBackup.error.decrypt"]);
  assert.doesNotMatch(description, /Failed to decrypt/u);
});

test("包格式无效和口令过短也走中文说明", () => {
  assert.equal(
    resolveConfigBackupErrorDescription(
      codedError(CONFIG_BACKUP_INVALID_PACKAGE_ERROR_CODE, "Backup package is not valid JSON"),
      formatZh,
    ),
    zhCN["settings.configBackup.error.invalidPackage"],
  );
  assert.equal(
    resolveConfigBackupErrorDescription(
      codedError(CONFIG_BACKUP_PASSPHRASE_TOO_SHORT_ERROR_CODE, "Passphrase is too short"),
      formatZh,
    ),
    "口令至少 8 个字符",
  );
});

test("未知 code 与普通错误保持底层原文，避免掩盖真实原因", () => {
  assert.equal(
    resolveConfigBackupErrorDescription(new Error("EACCES: permission denied"), formatZh),
    "EACCES: permission denied",
  );
  assert.equal(
    resolveConfigBackupErrorDescription(codedError("SOMETHING_ELSE", "WebDAV HTTP 401"), formatZh),
    "WebDAV HTTP 401",
  );
  assert.equal(resolveConfigBackupErrorDescription("plain failure", formatZh), "plain failure");
});

test("中英文都有备份失败说明的消息键", () => {
  for (const id of [
    "settings.configBackup.error.decrypt",
    "settings.configBackup.error.invalidPackage",
  ]) {
    assert.ok(zhCN[id], `zh-CN 缺少 ${id}`);
    assert.ok(enUS[id], `en-US 缺少 ${id}`);
  }
});
