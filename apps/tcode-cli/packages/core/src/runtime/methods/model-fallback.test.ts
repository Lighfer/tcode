import assert from "node:assert/strict";
import test from "node:test";
import type { ModelCatalogEntry } from "@tcode/contracts";
import {
  appendFallbackFailureNote,
  formatFallbackFailureNote,
  pickFallbackReasoningLevel,
  planFallbackSelection,
  readModelFailoverReason,
  selectNextModelFallback,
} from "./model-fallback.js";

test("超时、限流和 5xx 可以换备用模型", () => {
  assert.equal(readModelFailoverReason(contextError("timeout")), "timeout");
  assert.equal(readModelFailoverReason(contextError("rate_limited")), "rate_limited");
  assert.equal(readModelFailoverReason(contextError("server_error")), "server_error");
  assert.equal(readModelFailoverReason(contextError("provider_overloaded")), "provider_overloaded");
  assert.equal(readModelFailoverReason({ code: "model_request_timeout", context: {} }), "timeout");
});

test("没有 reason 时按状态码判断", () => {
  assert.equal(readModelFailoverReason({ context: { statusCode: 429 } }), "rate_limited");
  assert.equal(readModelFailoverReason({ context: { statusCode: 504 } }), "timeout");
  assert.equal(readModelFailoverReason({ context: { statusCode: 503 } }), "server_error");
});

test("鉴权、取消、内容拒绝和上下文超限不换模型", () => {
  for (const reason of [
    "auth_failed",
    "auth_refresh",
    "cancelled",
    "invalid_request",
    "context_exceeded",
  ]) {
    assert.equal(readModelFailoverReason(contextError(reason)), null);
  }
  assert.equal(
    readModelFailoverReason({ context: { reason: "auth_failed", statusCode: 500 } }),
    null,
  );
  assert.equal(readModelFailoverReason({ context: { statusCode: 401 } }), null);
  assert.equal(readModelFailoverReason(new Error("boom")), null);
});

test("备用链跳过当前模型和已经试过的模型", () => {
  const chain = [
    { providerId: "a", modelId: "primary" },
    { providerId: "a", modelId: "backup-1" },
    { providerId: "b", modelId: "backup-2" },
  ];
  assert.deepEqual(
    selectNextModelFallback({
      current: { providerId: "a", modelId: "primary" },
      chain,
      tried: [],
    }),
    { providerId: "a", modelId: "backup-1" },
  );
  assert.deepEqual(
    selectNextModelFallback({
      current: { providerId: "a", modelId: "backup-1" },
      chain,
      tried: [{ providerId: "a", modelId: "primary" }],
    }),
    { providerId: "b", modelId: "backup-2" },
  );
  assert.equal(
    selectNextModelFallback({
      current: { providerId: "b", modelId: "backup-2" },
      chain,
      tried: [
        { providerId: "a", modelId: "primary" },
        { providerId: "a", modelId: "backup-1" },
      ],
    }),
    null,
  );
});

test("备用模型沿用主模型档位，主模型档位不被支持时取备用模型的最高档", () => {
  assert.equal(
    pickFallbackReasoningLevel({ primaryLevel: "high", backupLevels: ["low", "medium", "high"] }),
    "high",
  );
  assert.equal(
    pickFallbackReasoningLevel({ primaryLevel: "max", backupLevels: ["low", "medium", "high"] }),
    "high",
  );
  assert.equal(
    pickFallbackReasoningLevel({ primaryLevel: undefined, backupLevels: ["off", "on"] }),
    "on",
  );
  assert.equal(pickFallbackReasoningLevel({ primaryLevel: "high", backupLevels: [] }), undefined);
});

test("备用选型带上补齐后的档位；没有模型目录时只能沿用主模型档位", () => {
  const catalog = [catalogEntry("a", "backup-1", ["low", "high"])];
  const target = { providerId: "a", modelId: "backup-1" };

  assert.deepEqual(planFallbackSelection({ target, primaryReasoningLevel: "medium", catalog }), {
    selection: { providerId: "a", modelId: "backup-1", options: { reasoningLevel: "high" } },
    reasoningLevel: "high",
  });
  assert.deepEqual(planFallbackSelection({ target, primaryReasoningLevel: "low", catalog }), {
    selection: { providerId: "a", modelId: "backup-1", options: { reasoningLevel: "low" } },
    reasoningLevel: "low",
  });
  assert.deepEqual(
    planFallbackSelection({ target, primaryReasoningLevel: "medium", catalog: undefined }),
    {
      selection: { providerId: "a", modelId: "backup-1", options: { reasoningLevel: "medium" } },
      reasoningLevel: "medium",
    },
  );
});

test("目录里查不到或带不可用原因的备用模型直接标为无法启用", () => {
  const catalog = [catalogEntry("b", "backup-2", ["high"], { disabledReason: "未配置密钥" })];

  const missing = planFallbackSelection({
    target: { providerId: "a", modelId: "ghost" },
    primaryReasoningLevel: "high",
    catalog,
  });
  assert.match(missing.unavailableReason ?? "", /不在当前可选的模型列表/);

  const disabled = planFallbackSelection({
    target: { providerId: "b", modelId: "backup-2" },
    primaryReasoningLevel: "high",
    catalog,
  });
  assert.match(disabled.unavailableReason ?? "", /未配置密钥/);
});

test("备用模型无法启用的原因追加到原错误消息，且不影响可换判断", () => {
  const error = Object.assign(new Error("Cannot connect to API"), {
    context: { reason: "server_error" },
  });
  const note = formatFallbackFailureNote([
    { providerId: "a", modelId: "backup-1", reason: "不在当前可选的模型列表中" },
    { providerId: "b", modelId: "backup-2", reason: "当前不可选用（未配置密钥）" },
  ]);
  assert.equal(
    note,
    "备用模型未能启用：a/backup-1（不在当前可选的模型列表中）；b/backup-2（当前不可选用（未配置密钥））",
  );

  appendFallbackFailureNote(error, note);
  appendFallbackFailureNote(error, note);
  assert.equal(error.message, `Cannot connect to API\n${note}`);
  assert.equal(readModelFailoverReason(error), "server_error");

  // 不是 Error 的失败值没有可写的 message，不能因此抛出新错误掩盖原失败。
  assert.doesNotThrow(() => appendFallbackFailureNote({ context: { reason: "timeout" } }, note));
});

function contextError(reason: string): { context: { reason: string } } {
  return { context: { reason } };
}

function catalogEntry(
  providerId: string,
  modelId: string,
  reasoningLevels: string[],
  extra: Partial<ModelCatalogEntry> = {},
): ModelCatalogEntry {
  return { providerId, modelId, reasoningLevels, current: false, ...extra };
}
