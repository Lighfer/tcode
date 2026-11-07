import assert from "node:assert/strict";
import test from "node:test";
import type { TCodeUiError } from "../src/lib/tcodeUiError.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { resolveChatErrorBannerDisplayMessage } from "../src/ChatErrorBanner.js";

/** 只实现 formatMessage 的最小 intl，足够覆盖横幅摘要的消息键解析。 */
const intl = {
  formatMessage: ({ id }: { id: string }) => zhCN[id] ?? id,
} as unknown as Parameters<typeof resolveChatErrorBannerDisplayMessage>[1];

function buildError(overrides: Partial<TCodeUiError>): TCodeUiError {
  return { message: "", ...overrides } as TCodeUiError;
}

test("通用连接失败说明在横幅里显示中文原因", () => {
  const message = resolveChatErrorBannerDisplayMessage(
    buildError({ message: "Cannot connect to API: connect ECONNREFUSED 127.0.0.1:59999" }),
    intl,
  );
  assert.equal(message, zhCN["chat.error.modelFailure.connection_refused"]);
});

test("校验类异常的通用失败说明显示返回内容无法识别", () => {
  const message = resolveChatErrorBannerDisplayMessage(
    buildError({
      message: "Model request failed.",
      attribution: { exceptionKind: "validation", errorPhase: "stream", source: "provider" },
    }),
    intl,
  );
  assert.equal(message, zhCN["chat.error.modelFailure.invalid_response"]);
});

test("供应商自己的报错原文和未知失败保持原文", () => {
  assert.equal(
    resolveChatErrorBannerDisplayMessage(
      buildError({ message: "Incorrect API key provided: sk-***" }),
      intl,
    ),
    "Incorrect API key provided: sk-***",
  );
  assert.equal(
    resolveChatErrorBannerDisplayMessage(buildError({ message: "Model request failed." }), intl),
    "Model request failed.",
  );
});
