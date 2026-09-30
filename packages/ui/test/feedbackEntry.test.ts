import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

const FEEDBACK_ENTRY_LABEL_KEYS = [
  "chat.error.feedback",
  "taskList.feedback",
  "remoteConnection.feedback",
] as const;

const REMOVED_ENTRY_TEXTS = [
  /报告问题/,
  /已打开反馈页面/,
  /产品文档/,
  /Report an issue/,
  /Opened the feedback page/,
  /Product docs/,
];

test("所有反馈入口统一显示为同讯反馈", () => {
  for (const key of FEEDBACK_ENTRY_LABEL_KEYS) {
    assert.equal(zhCN[key], "同讯反馈", `${key} 中文文案`);
    assert.equal(enUS[key], "Tongxun feedback", `${key} 英文文案`);
  }
});

test("点击反馈入口只提示渠道名称，中英文都有提示文案", () => {
  assert.equal(zhCN["feedback.channelTip"], "请通过同讯反馈渠道反馈问题");
  assert.match(enUS["feedback.channelTip"], /Tongxun feedback channel/);
});

test("界面文案不再出现报告问题、已打开反馈页面和产品文档入口", () => {
  for (const messages of [zhCN, enUS]) {
    for (const [key, text] of Object.entries(messages)) {
      for (const pattern of REMOVED_ENTRY_TEXTS) {
        assert.doesNotMatch(String(text), pattern, `${key} 仍包含已移除的入口文案`);
      }
    }
  }
});
