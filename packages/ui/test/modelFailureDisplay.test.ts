import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import {
  classifyModelFailure,
  composeModelFailureDetail,
  getModelFailureMessageId,
  getModelFailureRetryReasonMessageId,
  isLocalizableModelFailureMessage,
  type ModelFailureKind,
} from "../src/lib/modelFailureDisplay.js";

const ALL_KINDS: ModelFailureKind[] = [
  "connection_refused",
  "dns_failed",
  "timeout",
  "tls",
  "proxy",
  "network",
  "rate_limited",
  "server_error",
  "invalid_response",
];

test("连接被拒绝、解析失败和超时按原文关键字区分", () => {
  assert.equal(
    classifyModelFailure({
      message: "Cannot connect to API: connect ECONNREFUSED 127.0.0.1:59999",
    }),
    "connection_refused",
  );
  assert.equal(
    classifyModelFailure({ message: "Cannot connect to API: getaddrinfo ENOTFOUND model.qa.test" }),
    "dns_failed",
  );
  // “Connect Timeout” 同时含 connect 与 timeout，必须判为超时而不是通用网络失败。
  assert.equal(
    classifyModelFailure({
      message:
        "Cannot connect to API: Connect Timeout Error (attempted address: model.qa.test:59540, timeout: 10000ms)",
    }),
    "timeout",
  );
  assert.equal(
    classifyModelFailure({ message: "Cannot connect to API: socket hang up" }),
    "network",
  );
});

test("证书与代理错误优先于通用网络失败", () => {
  assert.equal(
    classifyModelFailure({ message: "Cannot connect to API: self signed certificate" }),
    "tls",
  );
  assert.equal(
    classifyModelFailure({ message: "Proxy connection failed for the provider request." }),
    "proxy",
  );
});

test("HTTP 状态码优先于原文，429 与 5xx 各有说法", () => {
  assert.equal(classifyModelFailure({ message: "whatever", statusCode: 429 }), "rate_limited");
  assert.equal(classifyModelFailure({ message: "whatever", statusCode: 502 }), "server_error");
  assert.equal(
    classifyModelFailure({ message: "whatever", attribution: { statusCode: 503 } }),
    "server_error",
  );
  assert.equal(classifyModelFailure({ message: "Unauthorized", statusCode: 401 }), null);
});

test("通用失败说明加校验类异常判为返回内容无法识别，缺证据时保持原文", () => {
  assert.equal(
    classifyModelFailure({
      message: "Model request failed.",
      attribution: { exceptionKind: "validation", errorPhase: "stream", source: "provider" },
    }),
    "invalid_response",
  );
  assert.equal(classifyModelFailure({ message: "Model request failed." }), null);
  assert.equal(
    classifyModelFailure({
      message: "Model request failed.",
      attribution: { exceptionKind: "api_call" },
    }),
    null,
  );
});

test("归因原因在原文没有线索时补位", () => {
  assert.equal(
    classifyModelFailure({
      message: "Provider marked the model request as retryable.",
      attribution: { reason: "stream_idle_timeout" },
    }),
    "timeout",
  );
  assert.equal(
    classifyModelFailure({ message: "Model request failed.", attribution: { reason: "unknown" } }),
    null,
  );
});

test("只有 Agent 的通用英文说明才允许被替换，供应商原文保持不动", () => {
  for (const message of [
    "Cannot connect to API: Connect Timeout Error",
    "Model request failed.",
    "Provider marked the model request as retryable.",
    "Network connection failed for the provider request.",
    "Provider returned a server error.",
  ]) {
    assert.equal(isLocalizableModelFailureMessage(message), true, message);
  }

  for (const message of [
    "Incorrect API key provided: sk-***",
    "The model `qwen` does not exist",
    "Rate limit reached for requests",
  ]) {
    assert.equal(isLocalizableModelFailureMessage(message), false, message);
  }
});

test("详情先放原始英文说明，再放原有详情", () => {
  assert.equal(
    composeModelFailureDetail(" Model request failed. ", "AI_JSONParseError: bad json"),
    "Model request failed.\n\nAI_JSONParseError: bad json",
  );
  assert.equal(composeModelFailureDetail("Model request failed."), "Model request failed.");
});

test("每个类别在中英文里都有横幅说明和重试原因", () => {
  for (const kind of ALL_KINDS) {
    for (const [name, locale] of [
      ["zh-CN", zhCN],
      ["en-US", enUS],
    ] as const) {
      for (const id of [
        getModelFailureMessageId(kind),
        getModelFailureRetryReasonMessageId(kind),
      ]) {
        assert.ok(
          typeof locale[id] === "string" && locale[id].length > 0,
          `${name} 缺少消息键 ${id}`,
        );
      }
    }
  }
});
