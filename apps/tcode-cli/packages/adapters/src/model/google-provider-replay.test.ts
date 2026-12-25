import assert from "node:assert/strict";
import test from "node:test";
import { createModelId, createModelProviderId, type ModelInputMessage } from "@tcode/contracts";
import { normalizeGoogleReplayHistory } from "./reasoning-history-normalization.js";
import { extractGoogleProviderReplay, withoutGoogleSignature } from "./runner-normalization.js";

function modelIdentity(provider: string, model: string) {
  return {
    providerId: createModelProviderId(provider),
    modelId: createModelId(model),
  };
}

test("extractGoogleProviderReplay 只保留 Google 签名字段", () => {
  assert.deepEqual(
    extractGoogleProviderReplay({
      google: { thoughtSignature: "sig-a", thought: true, groundingMetadata: {} },
      openai: { itemId: "item_1" },
    }),
    { google: { thoughtSignature: "sig-a" } },
  );
  assert.deepEqual(extractGoogleProviderReplay({ google: { signature: "sig-b" } }), {
    google: { signature: "sig-b" },
  });
});

test("extractGoogleProviderReplay 对其他供应商与空签名返回 undefined", () => {
  // Responses 的 itemId 若被回放，会改变已有协议请求；这里必须不带出。
  assert.equal(extractGoogleProviderReplay({ openai: { itemId: "item_1" } }), undefined);
  assert.equal(extractGoogleProviderReplay({ anthropic: { signature: "sig" } }), undefined);
  assert.equal(extractGoogleProviderReplay({ google: { thoughtSignature: "" } }), undefined);
  assert.equal(extractGoogleProviderReplay(undefined), undefined);
});

test("withoutGoogleSignature 移除 Google 签名字段并保留其他命名空间和字段", () => {
  assert.deepEqual(
    withoutGoogleSignature({
      google: { signature: "sig", thought: true },
      anthropic: { signature: "keep" },
    }),
    { google: { thought: true }, anthropic: { signature: "keep" } },
  );
  assert.equal(withoutGoogleSignature({ google: { thoughtSignature: "sig" } }), undefined);
});

test("Google 签名从元数据提取后可按模型身份回放或清理", () => {
  const replay = extractGoogleProviderReplay({
    google: { thoughtSignature: "sig-text", thought: true, groundingMetadata: {} },
    openai: { itemId: "item_1" },
  });
  assert.deepEqual(replay, { google: { thoughtSignature: "sig-text" } });

  const sourceIdentity = modelIdentity("provider-a", "gemini-4-neon");
  const messages: ModelInputMessage[] = [
    {
      role: "assistant",
      ...sourceIdentity,
      content: [
        {
          type: "reasoning",
          text: "thought",
          providerOptions: {
            google: { signature: "sig-thought", thought: true },
            anthropic: { signature: "keep" },
          },
        },
        { type: "text", text: "answer", ...(replay ? { providerReplay: replay } : {}) },
      ],
      toolCalls: [
        {
          id: "call_1",
          name: "Read",
          input: { file_path: "README.md" },
          providerReplay: { google: { thoughtSignature: "sig-tool" } },
        },
      ],
    },
    { role: "user", content: "next" },
  ];
  const snapshot = structuredClone(messages);

  assert.equal(normalizeGoogleReplayHistory(messages, sourceIdentity), messages);
  assert.deepEqual(messages, snapshot);

  assert.deepEqual(
    normalizeGoogleReplayHistory(messages, modelIdentity("provider-b", "gemini-4-hydrogen")),
    [
      {
        role: "assistant",
        ...sourceIdentity,
        content: [
          {
            type: "reasoning",
            text: "thought",
            providerOptions: {
              google: { thought: true },
              anthropic: { signature: "keep" },
            },
          },
          { type: "text", text: "answer" },
        ],
        toolCalls: [{ id: "call_1", name: "Read", input: { file_path: "README.md" } }],
      },
      { role: "user", content: "next" },
    ],
  );
  assert.deepEqual(messages, snapshot);
});
