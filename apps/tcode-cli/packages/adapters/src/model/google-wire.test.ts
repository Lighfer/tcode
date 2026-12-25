import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { generateText } from "ai";
import {
  createRegistryModelConfig,
  createRegistryProviderConfig,
  parseProviderConfig,
  parseTCodeBuiltinModelConfigRules,
} from "@tcode/provider";
import { AiSdkModelExecution } from "./model-execution.js";
import { createGenerateTextOptions } from "./runner-options.js";
import type { AiSdkModelTextRequest, ResolvedAiSdkModel } from "./runner-runtime.js";

const CAPTURED = "E2E_GOOGLE_CAPTURED";
const GOOGLE_API_KEY = "E2E_GOOGLE_FAKE_KEY";
const SESSION_ID = "google-wire-session";
const FORBIDDEN_IDENTITY_HEADER =
  /^(x-request-id|x-session-id|x-query-id|x-tcode-|x-opencode-|x-device)/iu;

type GoogleApiType = "google-generative-ai" | "google-interactions";
type GoogleTemplateId = "google" | "opencode-zen-google";

interface BuiltinGoogleTemplateRule {
  readonly templateId: string;
  readonly config: {
    readonly api: {
      readonly type: GoogleApiType;
      readonly baseUrl: string;
    };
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
      readonly templateRules: readonly BuiltinGoogleTemplateRule[];
    };
    readonly modelConfigRules: unknown;
  };
};
const rules = parseTCodeBuiltinModelConfigRules(release.config.modelConfigRules);

function requireTemplate(templateId: GoogleTemplateId): BuiltinGoogleTemplateRule {
  const template = release.config.providerConfigRules.templateRules.find(
    (candidate) => candidate.templateId === templateId,
  );
  assert.ok(template, `找不到 Google 模板: ${templateId}`);
  return template;
}

function assertNoRequestIdentityHeaders(request: Request): void {
  for (const headerName of request.headers.keys()) {
    assert.doesNotMatch(
      headerName,
      FORBIDDEN_IDENTITY_HEADER,
      `普通 Google 供应商不应发送请求归属头: ${headerName}`,
    );
  }
}

async function capture(input: {
  readonly templateId: GoogleTemplateId;
  readonly modelId: string;
  readonly reasoningLevel: string;
  readonly staticHeaders?: Record<string, string>;
  readonly respond?: () => Response;
}): Promise<{ request: Request; body: Record<string, unknown>; error: unknown }> {
  const template = requireTemplate(input.templateId);
  const { type: apiType, baseUrl } = template.config.api;
  const config = rules.resolve({
    providerId: input.templateId,
    templateId: input.templateId,
    modelId: input.modelId,
    apiType,
    baseUrl,
  });
  const modelConfig = createRegistryModelConfig(config);
  const provider = createRegistryProviderConfig(
    parseProviderConfig({
      group: "standard-personal",
      access: { type: "api-key", apiKey: GOOGLE_API_KEY },
      api: {
        type: apiType,
        baseUrl,
        ...(input.staticHeaders ? { headers: input.staticHeaders } : {}),
      },
    }),
  );
  assert.ok(modelConfig.ok, `Google 模型配置不完整: ${input.templateId}/${input.modelId}`);
  assert.ok(provider.ok, `Google 供应商配置不完整: ${input.templateId}`);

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
            { error: { code: 400, status: "INVALID_ARGUMENT", message: CAPTURED } },
            { status: 400 },
          )
        );
      },
    },
  );
  const bound = execution.bindModel({
    providerId: input.templateId,
    modelId: input.modelId,
    providerConfig: provider.config,
    supportsJsonSchemaOutput: modelConfig.config.properties.supportsJsonSchemaOutput,
    optionSpecs: {
      reasoningLevel: { map: reasoningMap },
      maxOutputTokens: { map: maxOutputMap },
    },
  });
  const resolved = bound.resolveRequest({
    options: { reasoningLevel: input.reasoningLevel, maxOutputTokens: 4096 },
  });
  const ready: ResolvedAiSdkModel = {
    ...resolved,
    properties: modelConfig.config.properties,
  };
  const request: AiSdkModelTextRequest = {
    messages: [{ role: "user", content: CAPTURED }],
    metadata: { sessionId: SESSION_ID, requestId: "google-wire-request" },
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
  assert.ok(captured, "应截获 Google 请求");
  return {
    request: captured,
    body: (await captured.clone().json()) as Record<string, unknown>,
    error,
  };
}

test("Google Interactions 模板按档位发送无状态请求且不携带 thinkingBudget", async () => {
  const baseUrl = requireTemplate("google").config.api.baseUrl;
  for (const level of ["low", "medium", "high", "xhigh"]) {
    const { request, body } = await capture({
      templateId: "google",
      modelId: "gemini-4-hydrogen",
      reasoningLevel: level,
    });
    assert.equal(request.url, `${baseUrl}/interactions`);
    assert.equal(request.headers.get("x-goog-api-key"), GOOGLE_API_KEY);
    assert.equal(request.headers.get("x-opencode-session"), null);
    assertNoRequestIdentityHeaders(request);
    assert.equal(body.store, false);
    assert.equal(Object.hasOwn(body, "previous_interaction_id"), false);
    assert.deepEqual(body.generation_config, {
      max_output_tokens: 4096,
      thinking_level: level,
      thinking_summaries: "auto",
    });
    assert.equal(JSON.stringify(body).includes("thinkingBudget"), false);
  }
});

test("OpenCode Zen Google 模板按档位发送 generateContent 请求且不携带 thinkingBudget", async () => {
  const baseUrl = requireTemplate("opencode-zen-google").config.api.baseUrl;
  for (const level of ["low", "medium", "high", "xhigh"]) {
    const { request, body } = await capture({
      templateId: "opencode-zen-google",
      modelId: "gemini-4-neon",
      reasoningLevel: level,
    });
    assert.equal(request.url, `${baseUrl}/models/gemini-4-neon:generateContent`);
    assert.equal(request.headers.get("x-goog-api-key"), GOOGLE_API_KEY);
    assert.equal(request.headers.get("x-opencode-session"), null);
    assertNoRequestIdentityHeaders(request);
    assert.deepEqual(body.generationConfig, {
      thinkingConfig: { thinkingLevel: level },
      maxOutputTokens: 4096,
    });
    assert.equal(JSON.stringify(body).includes("thinkingBudget"), false);
  }
});

test("普通 Google 供应商只发送静态头，不注入会话或归属头", async () => {
  for (const [templateId, modelId, level] of [
    ["google", "gemini-4-hydrogen", "low"],
    ["opencode-zen-google", "gemini-4-neon", "xhigh"],
  ] as const) {
    const { request } = await capture({
      templateId,
      modelId,
      reasoningLevel: level,
      staticHeaders: { "x-static": "1" },
    });
    assert.equal(request.headers.get("x-static"), "1");
    assert.equal(request.headers.get("x-goog-api-key"), GOOGLE_API_KEY);
    assert.equal(request.headers.get("x-opencode-session"), null);
    assertNoRequestIdentityHeaders(request);
  }
});

test("Google 错误体原样到达调用方", async () => {
  const cases = [
    [
      "Google 格式",
      {
        error: {
          code: 400,
          status: "INVALID_ARGUMENT",
          message: "Function call is missing a thought_signature",
        },
      },
      "Function call is missing a thought_signature",
    ],
    [
      "OpenCode 格式",
      {
        type: "error",
        error: {
          type: "MissingSessionID",
          message: "Request is missing x-opencode-session",
        },
      },
      "Request is missing x-opencode-session",
    ],
  ] as const;
  for (const [label, errorBody, message] of cases) {
    const { error } = await capture({
      templateId: "opencode-zen-google",
      modelId: "gemini-4-argon",
      reasoningLevel: "low",
      respond: () => Response.json(errorBody, { status: 400 }),
    });
    assert.ok(error, `${label} 应抛出错误`);
    const rendered = String((error as Error)?.message ?? error) + JSON.stringify(error);
    assert.ok(rendered.includes(message), `${label}: ${rendered}`);
  }
});
