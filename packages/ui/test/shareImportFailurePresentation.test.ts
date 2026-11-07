import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { resolveShareImportFailurePresentation } from "../src/root/shareImportIntent.js";

test("只读分享被非所有者导入时提示仅支持查看，且不提供重试", () => {
  const presentation = resolveShareImportFailurePresentation("import_not_allowed");
  assert.equal(presentation.messageId, "conversationShare.import.notAllowed");
  assert.equal(presentation.retryable, false);
});

test("分享格式版本过新时提示更新 TCode，且不提供重试", () => {
  const presentation = resolveShareImportFailurePresentation("unsupported_schema_version");
  assert.equal(presentation.messageId, "conversationShare.import.unsupportedVersion");
  assert.equal(presentation.retryable, false);
});

test("原有分类保持不变", () => {
  assert.deepEqual(resolveShareImportFailurePresentation("authentication_required"), {
    messageId: "conversationShare.import.loginRequired",
    retryable: false,
  });
  assert.equal(
    resolveShareImportFailurePresentation("not_found").messageId,
    "conversationShare.import.notFound",
  );
  assert.equal(
    resolveShareImportFailurePresentation("expired").messageId,
    "conversationShare.import.expired",
  );
  assert.equal(
    resolveShareImportFailurePresentation("invalid_contract").messageId,
    "conversationShare.import.integrityFailed",
  );
  assert.deepEqual(resolveShareImportFailurePresentation("network"), {
    messageId: "conversationShare.import.failed",
    retryable: true,
  });
});

test("新增分类的文案在中英文里都存在", () => {
  for (const id of [
    "conversationShare.import.notAllowed",
    "conversationShare.import.unsupportedVersion",
  ]) {
    assert.ok(zhCN[id], `zh-CN 缺少 ${id}`);
    assert.ok(enUS[id], `en-US 缺少 ${id}`);
  }
});
