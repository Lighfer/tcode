import assert from "node:assert/strict";
import test from "node:test";
import type { ConversationShareFailureIssue } from "@tcode/services";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { isConversationShareConnectionIssueOnly } from "../src/lib/conversationShareError.js";
import {
  classifyServiceFailure,
  describeServiceFailure,
} from "../src/lib/serviceFailureMessage.js";

const formatZh = (id: string, values?: Record<string, string>) =>
  (zhCN[id] ?? id).replace(/\{(\w+)\}/gu, (_, key: string) => values?.[key] ?? "");

test("Hub 不可达的底层原文都识别为连接失败", () => {
  for (const message of [
    "fetch failed",
    "Error: fetch failed",
    "net::ERR_CONNECTION_REFUSED",
    "Error: net::ERR_CONNECTION_REFUSED",
    "connect ECONNREFUSED 192.168.0.1:51234",
    "getaddrinfo ENOTFOUND hub.internal",
    "Failed to fetch",
  ]) {
    assert.deepEqual(classifyServiceFailure(message), { kind: "unreachable" }, message);
  }
});

test("插件未安装的原文识别出插件标识", () => {
  assert.deepEqual(classifyServiceFailure("Plugin not found: computer-use@tcode-hub"), {
    kind: "plugin_not_found",
    pluginId: "computer-use@tcode-hub",
  });
});

test("无法确认含义的错误保持原文", () => {
  for (const message of [
    "HTTP 500 Internal Server Error",
    "Checksum mismatch for plugin archive",
    "Plugin manifest is invalid",
  ]) {
    assert.equal(classifyServiceFailure(message), null, message);
    assert.equal(describeServiceFailure(message, formatZh), message);
  }
});

test("可识别的失败显示中文说明", () => {
  assert.equal(
    describeServiceFailure("fetch failed", formatZh),
    "无法连接服务，请检查网络，或联系管理员确认 TCode Hub 服务已启动后重试。",
  );
  assert.equal(
    describeServiceFailure("Plugin not found: computer-use@tcode-hub", formatZh),
    "没有找到插件 computer-use@tcode-hub，请先在插件市场安装后再启用。",
  );
});

test("中英文都有对应的消息键", () => {
  for (const id of [
    "serviceFailure.pluginNotFound",
    "serviceFailure.unreachable",
    "settings.computerUse.notInstalledToast",
    "conversationShare.preflight.reviewUnavailable",
    "conversationShare.partial.preflightUnavailable",
  ]) {
    assert.ok(zhCN[id], `zh-CN 缺少 ${id}`);
    assert.ok(enUS[id], `en-US 缺少 ${id}`);
  }
});

function issue(code: ConversationShareFailureIssue["code"]): ConversationShareFailureIssue {
  return { code, scope: "transport" } as ConversationShareFailureIssue;
}

test("阻断问题全部是服务连接故障时，预检摘要不写成内容问题", () => {
  assert.equal(isConversationShareConnectionIssueOnly([issue("service_unreachable")]), true);
  assert.equal(
    isConversationShareConnectionIssueOnly([issue("network"), issue("service_unavailable")]),
    true,
  );
  assert.equal(isConversationShareConnectionIssueOnly([]), false);
  assert.equal(
    isConversationShareConnectionIssueOnly([
      issue("service_unreachable"),
      issue("artifact_changed"),
    ]),
    false,
  );
  assert.equal(isConversationShareConnectionIssueOnly([issue("artifact_type_not_allowed")]), false);
});
