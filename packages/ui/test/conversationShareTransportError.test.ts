import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import {
  getConversationShareErrorDetails,
  resolveConversationShareFallbackIssueCode,
  resolveConversationShareIssueMessageId,
} from "../src/lib/conversationShareError.js";

const SERVICE_UNREACHABLE_MESSAGE_ID = "conversationShare.issue.serviceUnreachable";
const DEVICE_TOKEN_MESSAGE_ID = "conversationShare.error.authenticationRequired";
const PRIVATE_SHARE_IMPORT_MESSAGE_ID = "conversationShare.import.loginRequired";
const ACCOUNT_WORDING = /登录|账号|sign[ -]?in|log[ -]?in|account/iu;

function localizedMessages(messageId: string): [zh: string, en: string] {
  return [
    (zhCN as Record<string, string>)[messageId] ?? "",
    (enUS as Record<string, string>)[messageId] ?? "",
  ];
}

function fallbackIssueCodeOf(kind: string) {
  const error = Object.assign(new Error("share request failed"), { kind });
  return resolveConversationShareFallbackIssueCode(getConversationShareErrorDetails(error));
}

test("分享服务网络错误在预检失败时映射为服务不可达，并使用专用文案", () => {
  const code = fallbackIssueCodeOf("network");

  assert.equal(code, "service_unreachable");
  assert.equal(
    resolveConversationShareIssueMessageId({ code, scope: "transport" }),
    SERVICE_UNREACHABLE_MESSAGE_ID,
  );
});

test("服务不可达文案中英文齐全，指明连接失败与处理动作，不含阶段占位", () => {
  const zhMessage = (zhCN as Record<string, string>)[SERVICE_UNREACHABLE_MESSAGE_ID];
  const enMessage = (enUS as Record<string, string>)[SERVICE_UNREACHABLE_MESSAGE_ID];

  assert.match(zhMessage ?? "", /无法连接分享服务.*TCode Hub/u);
  assert.match(enMessage ?? "", /Could not reach the sharing service.*TCode Hub/u);
  for (const message of [zhMessage, enMessage]) {
    assert.equal(message?.includes("{phase}"), false);
  }
});

test("未分类的传输错误仍归入 unknown，不被误报为服务不可达", () => {
  assert.equal(fallbackIssueCodeOf("unknown"), "unknown");
  assert.equal(fallbackIssueCodeOf("authentication_required"), "unknown");
});

test("鉴权类分享提示中英文齐全，且不要求登录或提及账号", () => {
  for (const messageId of [DEVICE_TOKEN_MESSAGE_ID, PRIVATE_SHARE_IMPORT_MESSAGE_ID]) {
    for (const message of localizedMessages(messageId)) {
      assert.notEqual(message, "", `${messageId} 缺少文案`);
      assert.doesNotMatch(message, ACCOUNT_WORDING);
    }
  }
});

test("设备令牌类提示指明设备令牌，私有分享导入提示指明发布它的设备", () => {
  const [zhToken, enToken] = localizedMessages(DEVICE_TOKEN_MESSAGE_ID);
  assert.match(zhToken, /设备令牌/u);
  assert.match(enToken, /device token/iu);

  const [zhPrivate, enPrivate] = localizedMessages(PRIVATE_SHARE_IMPORT_MESSAGE_ID);
  assert.match(zhPrivate, /发布它的设备/u);
  assert.match(enPrivate, /device that published/iu);
});
