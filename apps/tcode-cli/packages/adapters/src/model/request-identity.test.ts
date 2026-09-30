import assert from "node:assert/strict";
import test from "node:test";
import { createGenerateTextOptions, createStreamTextOptions } from "./runner-options.js";
import type { AiSdkModelTextRequest, ResolvedAiSdkModel } from "./runner-runtime.js";

const FORBIDDEN_IDENTITY_HEADER =
  /^(x-request-id|x-session-id|x-query-id|x-tcode-|x-opencode-|x-device)/iu;

function createResolvedModel(overrides: Partial<ResolvedAiSdkModel>): ResolvedAiSdkModel {
  return {
    model: {},
    modelId: "model-a",
    providerId: "provider-a",
    providerKind: "openai-compatible",
    properties: {
      inputFormat: undefined,
      requiresMfjsToolSchema: false,
      supportsNativeWebSearch: false,
    },
    ...overrides,
  } as unknown as ResolvedAiSdkModel;
}

const request = {
  messages: [],
  tools: [],
  maxOutputTokens: 16,
} as unknown as AiSdkModelTextRequest;

const builders = [
  ["generateText", createGenerateTextOptions],
  ["streamText", createStreamTextOptions],
] as const;

for (const [name, build] of builders) {
  test(`${name} 请求头只包含服务商配置的静态头，不附带会话、追踪或设备标识`, () => {
    const options = build({
      includeModelIO: false,
      request,
      resolved: createResolvedModel({ headers: { "x-static": "1" } }),
    });

    assert.deepEqual(options.headers, { "x-static": "1" });
    for (const headerName of Object.keys(options.headers ?? {})) {
      assert.doesNotMatch(headerName, FORBIDDEN_IDENTITY_HEADER);
    }
  });

  test(`${name} 没有静态头时不生成任何请求头`, () => {
    const options = build({
      includeModelIO: false,
      request,
      resolved: createResolvedModel({}),
    });

    assert.equal(options.headers, undefined);
  });

  test(`${name} 的 Anthropic 请求不会生成 metadata.user_id`, () => {
    const options = build({
      includeModelIO: false,
      request,
      resolved: createResolvedModel({ providerKind: "anthropic" }),
    });

    const anthropicOptions = (options.providerOptions as Record<string, unknown> | undefined)
      ?.anthropic as Record<string, unknown> | undefined;
    assert.equal(anthropicOptions?.metadata, undefined);
  });

  test(`${name} 保留用户在服务商配置里显式写入的 Anthropic metadata`, () => {
    const providerOptions = { anthropic: { metadata: { userId: "user-supplied" } } };
    const options = build({
      includeModelIO: false,
      request,
      resolved: createResolvedModel({ providerKind: "anthropic", providerOptions }),
    });

    assert.deepEqual(
      (options.providerOptions as typeof providerOptions).anthropic.metadata,
      providerOptions.anthropic.metadata,
    );
  });
}
