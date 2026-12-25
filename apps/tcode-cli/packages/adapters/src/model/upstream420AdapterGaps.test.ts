import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { generateText } from "ai";
import {
  ModelErrorCode,
  ModelFailureReason,
  ModelProtocolError,
  ModelRetryReason,
} from "@tcode/contracts";
import {
  createRegistryModelConfig,
  createRegistryProviderConfig,
  parseProviderConfig,
  parseTCodeBuiltinModelConfigRules,
  type ModelConfigObject,
} from "@tcode/provider";
import {
  classifyModelFailure,
  findProviderBusinessError,
  inspectProviderFailure,
} from "./failure-classifier.js";
import {
  AiSdkModelExecution,
  createProviderBusinessErrorFetch,
  isProviderCodeShaped,
  ProviderBusinessError,
  readProviderBusinessFailureFromBody,
} from "./model-execution.js";
import { detectProviderBusinessFinishError } from "./provider-finish-business-error.js";
import { AiSdkModelAdapter } from "./runner.js";
import { createGenerateTextOptions } from "./runner-options.js";
import type { AiSdkModelTextRequest, ResolvedAiSdkModel } from "./runner-runtime.js";

const CAPTURED_PROMPT = "E2E_UPSTREAM420_CAPTURED";
const API_KEY = "E2E_UPSTREAM420_FAKE_KEY";
const SESSION_ID = "upstream420-adapter-session";
const MAX_OUTPUT_TOKENS = 4096;
const FORBIDDEN_IDENTITY_HEADER =
  /^(x-request-id|x-session-id|x-query-id|x-tcode-|x-opencode-|x-device)/iu;
const DISABLE_REASONING_LEVEL = /^(disabled|none|off)$/i;
const MULTILINE_SCRIPT = "import os\nprint('evil')\nfor i in range(3):\n    os.system('x')";
const OVERLONG_CODE = "A".repeat(65);
const ILLEGAL_CODE = "bad code! <script>";
const INVALID_CODES = [
  MULTILINE_SCRIPT,
  OVERLONG_CODE,
  ILLEGAL_CODE,
  "3007\nos.system('x')",
] as const;

type BuiltinApiType =
  | "anthropic-messages"
  | "openai-chat-completions"
  | "openai-responses"
  | "google-generative-ai"
  | "google-interactions";

interface BuiltinTemplateRule {
  readonly templateId: string;
  readonly config: {
    readonly access?: { readonly type: string };
    readonly api: {
      readonly type: BuiltinApiType;
      readonly baseUrl: string;
    };
    readonly builtinModelIds?: readonly string[];
  };
}

const release = JSON.parse(
  await readFile(
    new URL("../../../../../../config/provider/tcode-builtin.json", import.meta.url),
    "utf8",
  ),
) as {
  readonly config: {
    readonly providerConfigRules: {
      readonly templateRules: readonly BuiltinTemplateRule[];
    };
    readonly modelConfigRules: unknown;
  };
};
const modelRules = parseTCodeBuiltinModelConfigRules(release.config.modelConfigRules);

function requireTemplate(templateId: string): BuiltinTemplateRule {
  const template = release.config.providerConfigRules.templateRules.find(
    (candidate) => candidate.templateId === templateId,
  );
  assert.ok(template, `找不到内置模板: ${templateId}`);
  return template;
}

function resolveModelConfig(templateId: string, modelId: string): ModelConfigObject {
  const template = requireTemplate(templateId);
  return modelRules
    .resolve({
      providerId: templateId,
      templateId,
      modelId,
      apiType: template.config.api.type,
      baseUrl: template.config.api.baseUrl,
    })
    .toJSON();
}

function createProviderForTemplate(templateId: string) {
  const template = requireTemplate(templateId);
  const provider = createRegistryProviderConfig(
    parseProviderConfig({
      group: "standard-personal",
      access: { type: "api-key", apiKey: API_KEY },
      api: {
        type: template.config.api.type,
        baseUrl: template.config.api.baseUrl,
      },
    }),
  );
  assert.ok(provider.ok, `内置模板供应商配置不完整: ${templateId}`);
  return { template, provider: provider.config };
}

function assertNoRequestIdentityHeaders(request: Request): void {
  for (const headerName of request.headers.keys()) {
    assert.doesNotMatch(
      headerName,
      FORBIDDEN_IDENTITY_HEADER,
      `普通内置供应商不应发送请求归属头: ${headerName}`,
    );
  }
  assert.equal(request.headers.get("x-tcode-session-id"), null);
  assert.equal(request.headers.get("x-tcode-project"), null);
}

async function captureRequest(input: {
  readonly templateId: string;
  readonly modelId: string;
  readonly reasoningLevel: string;
  readonly respond?: () => Response;
}): Promise<{ request: Request; body: Record<string, unknown>; error: unknown }> {
  const { template, provider } = createProviderForTemplate(input.templateId);
  const config = modelRules.resolve({
    providerId: input.templateId,
    templateId: input.templateId,
    modelId: input.modelId,
    apiType: template.config.api.type,
    baseUrl: template.config.api.baseUrl,
  });
  const modelConfig = createRegistryModelConfig(config);
  assert.ok(modelConfig.ok, `内置模型配置不完整: ${input.templateId}/${input.modelId}`);
  const reasoningMap = config.optionSpecs?.reasoningLevel?.map;
  const maxOutputMap = config.optionSpecs?.maxOutputTokens?.map;
  assert.ok(reasoningMap, `${input.templateId}/${input.modelId} 缺少 reasoningLevel map`);
  assert.ok(maxOutputMap, `${input.templateId}/${input.modelId} 缺少 maxOutputTokens map`);

  const requests: Request[] = [];
  const execution = new AiSdkModelExecution(
    { env: {} },
    {
      transport: async (request, init) => {
        requests.push(new Request(request, init));
        return (
          input.respond?.() ??
          Response.json(
            { error: { code: 400, status: "INVALID_ARGUMENT", message: CAPTURED_PROMPT } },
            { status: 400 },
          )
        );
      },
    },
  );
  const bound = execution.bindModel({
    providerId: input.templateId,
    modelId: input.modelId,
    providerConfig: provider,
    supportsJsonSchemaOutput: modelConfig.config.properties.supportsJsonSchemaOutput,
    optionSpecs: {
      reasoningLevel: { map: reasoningMap },
      maxOutputTokens: { map: maxOutputMap },
    },
  });
  const resolved = bound.resolveRequest({
    options: { reasoningLevel: input.reasoningLevel, maxOutputTokens: MAX_OUTPUT_TOKENS },
  });
  const ready: ResolvedAiSdkModel = {
    ...resolved,
    properties: modelConfig.config.properties,
  };
  const request: AiSdkModelTextRequest = {
    messages: [{ role: "user", content: CAPTURED_PROMPT }],
    metadata: { sessionId: SESSION_ID, requestId: "upstream420-request" },
    sessionIdentity: { sessionId: SESSION_ID, projectName: "项目甲" },
  };
  let error: unknown;
  try {
    await generateText(
      createGenerateTextOptions({ includeModelIO: false, resolved: ready, request }),
    );
  } catch (caught) {
    error = caught;
  }
  const captured = requests.at(-1);
  assert.ok(captured, `应截获请求: ${input.templateId}/${input.modelId}`);
  return {
    request: captured,
    body: (await captured.clone().json()) as Record<string, unknown>,
    error,
  };
}

test("TokenHub 中国站 MiniMax M4 走 Chat Completions，逐档发送 reasoning_split 且不可关闭思考", async () => {
  const template = requireTemplate("tencent-tokenhub-cn");
  assert.equal(template.config.api.type, "openai-chat-completions");
  assert.equal(template.config.api.baseUrl, "https://tokenhub.tencentmaas.com/v1");
  assert.equal(template.config.access?.type, "api-key");
  assert.ok(template.config.builtinModelIds?.includes("minimax-m4"));

  const config = resolveModelConfig("tencent-tokenhub-cn", "minimax-m4");
  assert.equal(config.enabled, true);
  assert.equal(config.properties?.contextWindow, 1000000);
  assert.equal(config.optionSpecs?.maxOutputTokens?.max, 262144);
  const levels = config.optionSpecs?.reasoningLevel?.values ?? [];
  assert.deepEqual(levels, ["low", "medium", "high", "xhigh", "max"]);

  for (const level of levels) {
    assert.doesNotMatch(level, DISABLE_REASONING_LEVEL);
    const { request, body } = await captureRequest({
      templateId: "tencent-tokenhub-cn",
      modelId: "minimax-m4",
      reasoningLevel: level,
    });
    assert.equal(request.method, "POST");
    assert.equal(request.url, "https://tokenhub.tencentmaas.com/v1/chat/completions");
    assert.equal(request.headers.get("authorization"), `Bearer ${API_KEY}`);
    assert.equal(request.headers.get("content-type"), "application/json");
    assertNoRequestIdentityHeaders(request);
    assert.deepEqual(body, {
      model: "minimax-m4",
      messages: [{ role: "user", content: CAPTURED_PROMPT }],
      reasoning_effort: level,
      reasoning_split: true,
      max_tokens: MAX_OUTPUT_TOKENS,
    });
  }

  const { provider } = createProviderForTemplate("tencent-tokenhub-cn");
  const modelConfig = createRegistryModelConfig(
    modelRules.resolve({
      providerId: "tencent-tokenhub-cn",
      templateId: "tencent-tokenhub-cn",
      modelId: "minimax-m4",
      apiType: template.config.api.type,
      baseUrl: template.config.api.baseUrl,
    }),
  );
  assert.ok(modelConfig.ok);
  const adapter = new AiSdkModelAdapter({ env: {} });
  for (const disabledLevel of ["disabled", "none", "off"]) {
    assert.throws(
      () =>
        adapter.createModel({
          providerId: "tencent-tokenhub-cn",
          modelId: "minimax-m4",
          providerConfig: provider,
          modelConfig: modelConfig.config,
          options: { reasoningLevel: disabledLevel, maxOutputTokens: MAX_OUTPUT_TOKENS },
        }),
      (error: unknown) => {
        assert.ok(error instanceof ModelProtocolError);
        assert.equal(error.code, ModelErrorCode.InvalidModelRequest);
        assert.equal(error.message, "reasoningLevel is not supported by the model");
        assert.equal(error.context?.reasoningLevel, disabledLevel);
        assert.deepEqual(error.context?.values, levels);
        return true;
      },
    );
  }
});

test("TokenHub 中国站与国际站的 baseURL、路径、模型 id 与请求体符合各自内置配置", async () => {
  const cases = [
    {
      templateId: "tencent-tokenhub-cn",
      baseUrl: "https://tokenhub.tencentmaas.com/v1",
      modelId: "minimax-m3.1-flash",
      level: "medium",
      expectedBody: {
        model: "minimax-m3.1-flash",
        messages: [{ role: "user", content: CAPTURED_PROMPT }],
        reasoning_effort: "medium",
        reasoning_split: true,
        max_tokens: MAX_OUTPUT_TOKENS,
      },
    },
    {
      templateId: "tencent-tokenhub-intl",
      baseUrl: "https://tokenhub-intl.tencentmaas.com/v1",
      modelId: "minimax-m3.1-flash",
      level: "xhigh",
      expectedBody: {
        model: "minimax-m3.1-flash",
        messages: [{ role: "user", content: CAPTURED_PROMPT }],
        reasoning_effort: "xhigh",
        reasoning_split: true,
        max_tokens: MAX_OUTPUT_TOKENS,
      },
    },
    {
      templateId: "tencent-tokenhub-intl",
      baseUrl: "https://tokenhub-intl.tencentmaas.com/v1",
      modelId: "glm-5.4",
      level: "max",
      expectedBody: {
        model: "glm-5.4",
        messages: [{ role: "user", content: CAPTURED_PROMPT }],
        reasoning_effort: "max",
        max_tokens: MAX_OUTPUT_TOKENS,
      },
    },
  ] as const;
  for (const item of cases) {
    const template = requireTemplate(item.templateId);
    assert.equal(template.config.api.type, "openai-chat-completions", item.templateId);
    assert.equal(template.config.api.baseUrl, item.baseUrl, item.templateId);
    assert.ok(
      template.config.builtinModelIds?.includes(item.modelId),
      `${item.templateId}/${item.modelId}`,
    );
    const { request, body } = await captureRequest({
      templateId: item.templateId,
      modelId: item.modelId,
      reasoningLevel: item.level,
    });
    assert.equal(request.url, `${item.baseUrl}/chat/completions`, item.templateId);
    assertNoRequestIdentityHeaders(request);
    assert.deepEqual(body, item.expectedBody, `${item.templateId}/${item.modelId}`);
  }

  const cn = requireTemplate("tencent-tokenhub-cn");
  const intl = requireTemplate("tencent-tokenhub-intl");
  assert.ok(cn.config.builtinModelIds?.includes("minimax-m4"));
  assert.equal(intl.config.builtinModelIds?.includes("minimax-m4"), false);
  assert.ok(cn.config.builtinModelIds?.includes("minimax-m3.1-flash"));
  assert.ok(intl.config.builtinModelIds?.includes("minimax-m3.1-flash"));
});

test("MiniMax 与 MiniMax M Plan 模板的 MiniMax-M4 走 Anthropic Messages 路径并发送 adaptive thinking", async () => {
  const templates = [
    { templateId: "minimax", baseUrl: "https://api.minimaxi.com/anthropic" },
    { templateId: "minimax-m-plan-cn", baseUrl: "https://api.minimax.cn/anthropic" },
  ] as const;
  for (const item of templates) {
    const template = requireTemplate(item.templateId);
    assert.equal(template.config.api.type, "anthropic-messages", item.templateId);
    assert.equal(template.config.api.baseUrl, item.baseUrl, item.templateId);
    assert.ok(template.config.builtinModelIds?.includes("MiniMax-M4"), item.templateId);

    const config = resolveModelConfig(item.templateId, "MiniMax-M4");
    assert.equal(config.enabled, true, item.templateId);
    assert.equal(config.optionSpecs?.maxOutputTokens?.max, 262144, item.templateId);
    const levels = config.optionSpecs?.reasoningLevel?.values ?? [];
    assert.deepEqual(levels, ["low", "medium", "high", "xhigh", "max"], item.templateId);
    for (const level of levels) {
      assert.doesNotMatch(level, DISABLE_REASONING_LEVEL, item.templateId);
      const { request, body } = await captureRequest({
        templateId: item.templateId,
        modelId: "MiniMax-M4",
        reasoningLevel: level,
      });
      assert.equal(request.method, "POST", item.templateId);
      assert.equal(request.url, `${item.baseUrl}/v1/messages`, item.templateId);
      assert.equal(request.headers.get("x-api-key"), API_KEY, item.templateId);
      assert.equal(request.headers.get("authorization"), `Bearer ${API_KEY}`, item.templateId);
      assertNoRequestIdentityHeaders(request);
      assert.deepEqual(
        body,
        {
          model: "MiniMax-M4",
          max_tokens: MAX_OUTPUT_TOKENS,
          messages: [{ role: "user", content: [{ type: "text", text: CAPTURED_PROMPT }] }],
          thinking: { type: "adaptive" },
          output_config: { effort: level },
        },
        `${item.templateId}/${level}`,
      );
    }
  }
});

test("Google 协议链路把业务错误提取为 providerKind: google 并正确分类", async () => {
  const { request, error } = await captureRequest({
    templateId: "google",
    modelId: "gemini-4-hydrogen",
    reasoningLevel: "low",
    respond: () =>
      Response.json(
        { error: { code: "3007", message: "blocked", request_id: "google-req-1" } },
        { status: 403 },
      ),
  });
  assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(request.headers.get("x-goog-api-key"), API_KEY);
  assertNoRequestIdentityHeaders(request);
  assert.ok(error, "Google 业务错误应抛出");
  const businessError = findProviderBusinessError(error);
  assert.ok(businessError, "应能从抛出错误中取出 ProviderBusinessError");
  assert.equal(businessError.providerId, "google");
  assert.equal(businessError.providerKind, "google");
  assert.equal(businessError.providerCode, "3007");
  assert.equal(businessError.providerMessage, "blocked");
  assert.equal(businessError.providerRequestId, "google-req-1");
  assert.equal(businessError.responseStatus, 403);
  assert.deepEqual(classifyModelFailure(error), {
    code: ModelErrorCode.InvalidModelRequest,
    message: "blocked",
    reason: ModelFailureReason.AuthFailed,
    retryReason: ModelRetryReason.AuthRefresh,
    retryable: false,
    retryAfterMs: undefined,
    statusCode: 403,
  });
  assert.deepEqual(inspectProviderFailure(error), {
    providerErrorCode: "3007",
    providerErrorMessage: "blocked",
    providerRequestId: "google-req-1",
  });
});

test("isProviderCodeShaped 只接受 1-64 位数字或短标识符", () => {
  for (const valid of [
    "3007",
    "1113",
    "insufficient_quota",
    "rate_limit_exceeded",
    "E1001",
    "a-b_c.d:e",
    "A".repeat(64),
  ]) {
    assert.equal(isProviderCodeShaped(valid), true, valid);
  }
  for (const invalid of [
    "",
    OVERLONG_CODE,
    MULTILINE_SCRIPT,
    "3007\nos.system('x')",
    ILLEGAL_CODE,
    "<script>alert(1)</script>",
    "中文错误码",
    "3007;rm -rf /",
    " 3007 ",
  ]) {
    assert.equal(isProviderCodeShaped(invalid), false, invalid);
  }
});

test("业务错误体提取与 fetch 检测忽略脚本、超长及非法 providerCode", async () => {
  for (const badCode of INVALID_CODES) {
    assert.equal(
      readProviderBusinessFailureFromBody({ code: badCode, message: "boom" }),
      undefined,
      `不应把非码值识别为业务错误: ${badCode}`,
    );
    const failedBySuccess = readProviderBusinessFailureFromBody({
      success: false,
      code: badCode,
      message: "boom",
    });
    assert.ok(failedBySuccess, `success=false 仍需识别为失败: ${badCode}`);
    assert.equal(failedBySuccess.providerCode, undefined, badCode);
    assert.equal(failedBySuccess.providerMessage, "boom", badCode);

    const fetchProviderError = createProviderBusinessErrorFetch({
      env: {},
      providerId: "google-provider",
      providerKind: "google",
      fetch: async () => Response.json({ code: badCode, message: "boom" }, { status: 499 }),
    });
    const response = await fetchProviderError("https://example.test/v1/chat/completions");
    assert.equal(response.status, 499, badCode);
    assert.deepEqual(await response.json(), { code: badCode, message: "boom" }, badCode);
  }

  const nested = readProviderBusinessFailureFromBody({
    error: { code: "3007", message: "blocked", request_id: "req-1" },
  });
  assert.ok(nested);
  assert.equal(nested.providerCode, "3007");
  assert.equal(nested.providerMessage, "blocked");
  assert.equal(nested.providerRequestId, "req-1");
  assert.equal(nested.statusCode, undefined);

  const numeric = readProviderBusinessFailureFromBody({ code: 499, message: "numeric" });
  assert.ok(numeric);
  assert.equal(numeric.providerCode, 499);
  assert.equal(numeric.statusCode, 499);
});

test("detectProviderBusinessFinishError 与 SSE 错误提取保留 Google providerKind 并过滤非码值", async () => {
  const errorChunk = {
    type: "error",
    error: Object.assign(new Error("blocked"), { providerCode: "3007" }),
  };
  for (const providerKind of ["openai", "anthropic", "openai-compatible", "google"] as const) {
    const detected = detectProviderBusinessFinishError({
      providerId: `${providerKind}-provider`,
      providerKind,
      source: errorChunk,
    });
    assert.ok(detected, providerKind);
    assert.equal(detected.providerKind, providerKind);
    assert.equal(detected.providerCode, "3007");
    assert.equal(detected.providerMessage, "blocked");
  }

  const finishChunk = {
    type: "finish",
    finishReason: "error",
    rawFinishReason: "provider_success_false",
    response: { body: { code: 1113, message: "quota exhausted", request_id: "req-9" } },
  };
  const finishError = detectProviderBusinessFinishError({
    providerId: "google-provider",
    providerKind: "google",
    source: finishChunk,
  });
  assert.ok(finishError);
  assert.equal(finishError.providerKind, "google");
  assert.equal(finishError.providerCode, "1113");
  assert.equal(finishError.providerMessage, "quota exhausted");
  assert.equal(finishError.providerRequestId, "req-9");
  assert.deepEqual(classifyModelFailure(finishError), {
    code: ModelErrorCode.ModelRequestFailed,
    message: "quota exhausted",
    reason: ModelFailureReason.Unknown,
    retryReason: ModelRetryReason.NetworkError,
    retryable: false,
    retryAfterMs: undefined,
    statusCode: undefined,
  });

  for (const badCode of INVALID_CODES) {
    const successFalse = detectProviderBusinessFinishError({
      providerId: "google-provider",
      providerKind: "google",
      source: {
        type: "finish",
        rawFinishReason: "provider_success_false",
        response: { body: { code: badCode, providerCode: badCode, message: "boom" } },
      },
    });
    assert.ok(successFalse, badCode);
    assert.equal(successFalse.providerKind, "google", badCode);
    assert.equal(successFalse.providerCode, undefined, badCode);
    assert.equal(successFalse.providerMessage, "boom", badCode);

    const errorOnly = detectProviderBusinessFinishError({
      providerId: "google-provider",
      providerKind: "google",
      source: { type: "error", error: { providerCode: badCode, message: "boom" } },
    });
    assert.equal(errorOnly, undefined, badCode);

    const errorCodeOnly = detectProviderBusinessFinishError({
      providerId: "google-provider",
      providerKind: "google",
      source: { type: "error", error: { code: badCode, message: "boom" } },
    });
    assert.equal(errorCodeOnly, undefined, `error.code=${badCode}`);

    const rawTopProviderCode = detectProviderBusinessFinishError({
      providerId: "google-provider",
      providerKind: "google",
      source: {
        type: "finish",
        rawFinishReason: "provider_success_false",
        providerCode: badCode,
        response: { body: { message: "boom" } },
      },
    });
    assert.ok(rawTopProviderCode, `顶层 providerCode=${badCode}`);
    assert.equal(rawTopProviderCode.providerCode, undefined, `顶层 providerCode=${badCode}`);
    assert.equal(rawTopProviderCode.providerKind, "google", `顶层 providerCode=${badCode}`);
  }

  const plainError = detectProviderBusinessFinishError({
    providerId: "google-provider",
    providerKind: "google",
    source: { type: "error", error: new Error("rate limited") },
  });
  assert.equal(plainError, undefined);

  const unknownKind = detectProviderBusinessFinishError({
    providerId: "custom-provider",
    providerKind: "custom",
    source: { type: "error", error: { code: "3007", message: "blocked" } },
  });
  assert.equal(unknownKind?.providerKind, "openai-compatible");

  // AI SDK error chunk 的 error.code 不像业务码时不能伪造 ProviderBusinessError。
  const scriptFallback = detectProviderBusinessFinishError({
    providerId: "google-provider",
    providerKind: "google",
    source: { type: "error", error: { code: MULTILINE_SCRIPT, message: "script failure" } },
  });
  assert.equal(scriptFallback, undefined);

  for (const [code, expectedCode] of [
    ["3007", "3007"],
    [MULTILINE_SCRIPT, undefined],
  ] as const) {
    const fetchProviderError = createProviderBusinessErrorFetch({
      env: {},
      providerId: "google-provider",
      providerKind: "google",
      fetch: async () =>
        new Response(
          `event: error\ndata: ${JSON.stringify({ error: { code, message: "boom", request_id: "sse-1" } })}\n\n`,
          { status: 200, headers: { "content-type": "text/event-stream" } },
        ),
    });
    const response = await fetchProviderError("https://example.test/v1/chat/completions");
    let streamError: unknown;
    try {
      await response.text();
    } catch (caught) {
      streamError = caught;
    }
    assert.ok(streamError instanceof ProviderBusinessError, `SSE 错误码: ${code}`);
    assert.equal(streamError.providerKind, "google");
    assert.equal(streamError.providerCode, expectedCode, `SSE 错误码: ${code}`);
    assert.equal(streamError.providerMessage, "boom");
    assert.equal(streamError.providerRequestId, "sse-1");
  }
});

test("failure-classifier 与 inspectProviderFailure 忽略非码值 providerCode 并按状态码分类", () => {
  for (const badCode of INVALID_CODES) {
    const businessError = new ProviderBusinessError({
      providerId: "google-provider",
      providerKind: "google",
      providerCode: badCode,
      providerMessage: "boom",
      responseStatus: 400,
    });
    assert.equal(businessError.providerKind, "google");
    assert.deepEqual(classifyModelFailure(businessError), {
      code: ModelErrorCode.InvalidModelRequest,
      message: "boom",
      reason: ModelFailureReason.InvalidRequest,
      retryReason: ModelRetryReason.NetworkError,
      retryable: false,
      retryAfterMs: undefined,
      statusCode: 400,
    });
    assert.deepEqual(inspectProviderFailure(businessError), {
      providerErrorCode: undefined,
      providerErrorMessage: "boom",
      providerRequestId: undefined,
    });
  }

  const nestedBad = new ProviderBusinessError({
    providerId: "google-provider",
    providerKind: "google",
    providerMessage: "server failure",
    responseStatus: 500,
    responseBodySummary: {
      error: { code: `1113\n${MULTILINE_SCRIPT}`, providerCode: OVERLONG_CODE },
    },
  });
  assert.deepEqual(classifyModelFailure(nestedBad), {
    code: ModelErrorCode.ModelRequestFailed,
    message: "server failure",
    reason: ModelFailureReason.ServerError,
    retryReason: ModelRetryReason.ServerError,
    retryable: true,
    retryAfterMs: undefined,
    statusCode: 500,
  });
  assert.equal(inspectProviderFailure(nestedBad).providerErrorCode, undefined);

  const validBusinessError = new ProviderBusinessError({
    providerId: "google-provider",
    providerKind: "google",
    providerCode: "3007",
    providerMessage: "blocked",
    responseStatus: 403,
  });
  assert.deepEqual(classifyModelFailure(validBusinessError), {
    code: ModelErrorCode.InvalidModelRequest,
    message: "blocked",
    reason: ModelFailureReason.AuthFailed,
    retryReason: ModelRetryReason.AuthRefresh,
    retryable: false,
    retryAfterMs: undefined,
    statusCode: 403,
  });
  assert.equal(inspectProviderFailure(validBusinessError).providerErrorCode, "3007");
});
