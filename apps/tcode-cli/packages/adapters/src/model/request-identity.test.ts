import assert from "node:assert/strict";
import test from "node:test";
import type { ModelSessionIdentity } from "@tcode/contracts";
import { createGenerateTextOptions, createStreamTextOptions } from "./runner-options.js";
import type { AiSdkModelTextRequest, ResolvedAiSdkModel } from "./runner-runtime.js";

// 非 Hub 受管服务商的请求不得携带这些标识；Hub 受管服务商的两个归属头见下方专门用例。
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

function createRequest(sessionIdentity?: ModelSessionIdentity): AiSdkModelTextRequest {
  return {
    messages: [],
    tools: [],
    maxOutputTokens: 16,
    ...(sessionIdentity ? { sessionIdentity } : {}),
  } as unknown as AiSdkModelTextRequest;
}

const request = createRequest();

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

  test(`${name} 非 Hub 受管服务商即使收到会话归属也不写入请求头，同名静态头原样保留`, () => {
    const options = build({
      includeModelIO: false,
      request: createRequest({ sessionId: "session-1", projectName: "项目甲" }),
      resolved: createResolvedModel({
        providerId: "personal-provider",
        headers: { "x-tcode-project": "user-static", "x-static": "1" },
      }),
    });

    assert.deepEqual(options.headers, { "x-tcode-project": "user-static", "x-static": "1" });
  });

  test(`${name} 没有静态头时不生成任何请求头`, () => {
    const options = build({
      includeModelIO: false,
      request,
      resolved: createResolvedModel({}),
    });

    assert.equal(options.headers, undefined);
  });

  test(`${name} Hub 受管服务商：带会话 ID 和 encodeURIComponent 编码的项目名，静态头保留`, () => {
    const projectName = "智能文档解析 (v2)/测试";
    const options = build({
      includeModelIO: false,
      request: createRequest({ sessionId: "session-root", projectName }),
      resolved: createResolvedModel({
        providerId: "hub:internal-gateway",
        headers: { "x-static": "1" },
      }),
    });

    assert.deepEqual(options.headers, {
      "x-static": "1",
      "X-TCode-Session-Id": "session-root",
      "X-TCode-Project": encodeURIComponent(projectName),
    });
    // 网关侧按约定用 decodeURIComponent 还原。
    assert.equal(
      decodeURIComponent((options.headers as Record<string, string>)["X-TCode-Project"]!),
      projectName,
    );
  });

  test(`${name} Hub 受管服务商：会话没有项目时只带会话 ID，不带项目头`, () => {
    const options = build({
      includeModelIO: false,
      request: createRequest({ sessionId: "session-root" }),
      resolved: createResolvedModel({ providerId: "hub:internal-gateway" }),
    });

    assert.deepEqual(options.headers, { "X-TCode-Session-Id": "session-root" });
  });

  test(`${name} Hub 受管服务商：请求不属于任何会话时不带归属头`, () => {
    const options = build({
      includeModelIO: false,
      request,
      resolved: createResolvedModel({
        providerId: "hub:internal-gateway",
        headers: { "x-static": "1" },
      }),
    });

    assert.deepEqual(options.headers, { "x-static": "1" });
  });

  test(`${name} Hub 受管服务商：静态头里的同名头（任意大小写）不能冒充归属，没有项目时也不残留`, () => {
    const options = build({
      includeModelIO: false,
      request: createRequest({ sessionId: "session-real" }),
      resolved: createResolvedModel({
        providerId: "hub:internal-gateway",
        headers: {
          "x-tcode-session-id": "spoofed-session",
          "X-TCODE-PROJECT": "spoofed-project",
          "x-static": "1",
        },
      }),
    });

    assert.deepEqual(options.headers, {
      "x-static": "1",
      "X-TCode-Session-Id": "session-real",
    });
  });

  test(`${name} Hub 受管服务商：项目名含孤立代理项时仍能生成合法请求头`, () => {
    const options = build({
      includeModelIO: false,
      request: createRequest({ sessionId: "session-1", projectName: "项目\ud800名" }),
      resolved: createResolvedModel({ providerId: "hub:internal-gateway" }),
    });

    const headers = options.headers as Record<string, string>;
    assert.equal(decodeURIComponent(headers["X-TCode-Project"]!), "项目\ufffd名");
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
