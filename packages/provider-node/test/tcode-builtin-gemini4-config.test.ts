import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { compileModelOptionMaps } from "@tcode/model-option-map";
import type { ModelConfigObject } from "@tcode/provider";
import { decodeTCodeBuiltinRelease } from "../src/tcode-builtin-release.js";

const releasePath = resolve(import.meta.dirname, "../../../config/provider/tcode-builtin.json");
const release = decodeTCodeBuiltinRelease(JSON.parse(await readFile(releasePath, "utf8")));
const templates = release.config.providerTemplates;
const rules = release.config.modelConfigRules;

const GEMINI4 = ["gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen", "gemini-4-argon"];
const XHIGH_MODELS = new Set(["gemini-4-neon", "gemini-4-hydrogen"]);
const MAX_OUTPUT = 65536;
const CONTEXT_WINDOW = 1048576;
const GOOGLE_TEMPLATES = {
  google: {
    apiType: "google-interactions",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
  },
  "opencode-zen-google": {
    apiType: "google-generative-ai",
    baseUrl: "https://opencode.ai/inference/google/v1beta",
  },
} as const;

function requireTemplate(templateId: string) {
  const template = templates.get(templateId);
  assert.ok(template, `内置模板不存在: ${templateId}`);
  return template;
}

function resolveModelConfig(templateId: string, modelId: string): ModelConfigObject {
  const template = requireTemplate(templateId);
  return rules
    .resolve({
      providerId: "custom",
      templateId,
      apiType: template.config.api?.type,
      baseUrl: template.config.api?.baseUrl,
      modelId,
    })
    .toJSON();
}

function finalBody(config: ModelConfigObject, reasoningLevel: string): unknown {
  const reasoning = config.optionSpecs?.reasoningLevel;
  const maxOutput = config.optionSpecs?.maxOutputTokens;
  assert.ok(reasoning?.map, "缺少 reasoningLevel map");
  assert.ok(maxOutput?.map, "缺少 maxOutputTokens map");
  const maxOutputTokens = maxOutput.max;
  assert.ok(typeof maxOutputTokens === "number", "缺少 maxOutputTokens.max");
  const body = compileModelOptionMaps({
    reasoningLevel: { map: reasoning.map },
    maxOutputTokens: { map: maxOutput.map },
  }).apply({}, { reasoningLevel, maxOutputTokens });
  return JSON.parse(JSON.stringify(body)) as unknown;
}

test("TCode 内置配置提供 Google 与 OpenCode Zen Google 模板，并有意图地不提供 OpenCode Go Google", () => {
  for (const [templateId, expected] of Object.entries(GOOGLE_TEMPLATES)) {
    const template = requireTemplate(templateId);
    assert.equal(template.config.api?.type, expected.apiType, templateId);
    assert.equal(template.config.api?.baseUrl, expected.baseUrl, templateId);
    assert.equal(template.config.access?.type, "api-key", templateId);
    assert.deepEqual(template.config.builtinModelIds, GEMINI4, templateId);
  }
  // 普通第三方供应商不发送 x-opencode-session；OpenCode Go 的 Google 端点缺少该头会返回 400。
  // TCode 保留 request-identity.test.ts 的静态头边界，不恢复该模板，也不注入会话头。
  assert.equal(templates.has("opencode-go-google"), false);
  const openrouter = requireTemplate("openrouter");
  assert.equal(openrouter.config.api?.type, "anthropic-messages");
  assert.equal(openrouter.config.api?.baseUrl, "https://openrouter.ai/api");
  for (const modelId of GEMINI4) {
    assert.ok(openrouter.config.builtinModelIds?.includes(`google/${modelId}`), modelId);
  }
});

test("Google 与 OpenCode Zen Google 模板的 Gemini 4 能力与最终请求体符合约定", () => {
  for (const templateId of Object.keys(GOOGLE_TEMPLATES)) {
    const template = requireTemplate(templateId);
    for (const modelId of template.config.builtinModelIds ?? []) {
      const config = resolveModelConfig(templateId, modelId);
      const where = `${templateId}/${modelId}`;
      assert.equal(config.enabled, true, where);
      assert.equal(config.properties?.contextWindow, CONTEXT_WINDOW, where);
      assert.equal(config.properties?.supportsToolCall, true, where);
      assert.equal(config.properties?.supportsJsonSchemaOutput, true, where);
      assert.equal(config.properties?.supportsMidConversationSystem, false, where);
      assert.equal(config.properties?.supportsNativeWebSearch, false, where);
      assert.deepEqual(
        config.properties?.inputFormat,
        {
          supportsText: true,
          supportsImage: true,
          supportsVideo: true,
          supportsAudio: true,
          supportsPdf: true,
        },
        where,
      );
      assert.equal(config.optionSpecs?.maxOutputTokens?.max, MAX_OUTPUT, where);
      const levels = XHIGH_MODELS.has(modelId)
        ? ["low", "medium", "high", "xhigh"]
        : ["low", "medium", "high"];
      assert.deepEqual(config.optionSpecs?.reasoningLevel?.values, levels, where);
      for (const level of levels) {
        const body = finalBody(config, level);
        if (template.config.api?.type === "google-interactions") {
          assert.deepEqual(
            body,
            {
              generation_config: {
                thinking_level: level,
                thinking_summaries: "auto",
                max_output_tokens: MAX_OUTPUT,
              },
            },
            where,
          );
        } else {
          assert.deepEqual(
            body,
            {
              generationConfig: {
                thinkingConfig: { thinkingLevel: level },
                maxOutputTokens: MAX_OUTPUT,
              },
            },
            where,
          );
        }
        assert.equal(JSON.stringify(body).includes("thinkingBudget"), false, where);
      }
    }
  }
});

test("OpenRouter 的 Gemini 4 成员在 Messages 协议上按 effort 映射", () => {
  const openrouter = requireTemplate("openrouter");
  for (const modelId of GEMINI4) {
    const where = `openrouter/google/${modelId}`;
    assert.ok(openrouter.config.builtinModelIds?.includes(`google/${modelId}`), where);
    const config = resolveModelConfig("openrouter", `google/${modelId}`);
    assert.equal(config.enabled, true, where);
    const levels = XHIGH_MODELS.has(modelId)
      ? ["low", "medium", "high", "xhigh"]
      : ["low", "medium", "high"];
    assert.deepEqual(config.optionSpecs?.reasoningLevel?.values, levels, where);
    for (const level of levels) {
      assert.deepEqual(
        finalBody(config, level),
        {
          output_config: { effort: level },
          max_tokens: MAX_OUTPUT,
        },
        where,
      );
    }
  }
});

test("自定义 Google 协议供应商仍解析到可编译的完整配置", () => {
  for (const apiType of ["google-interactions", "google-generative-ai"] as const) {
    const config = rules
      .resolve({
        providerId: "custom",
        apiType,
        baseUrl: "https://example.com/v1beta",
        modelId: "some-future-model",
      })
      .toJSON();
    for (const level of config.optionSpecs?.reasoningLevel?.values ?? []) {
      assert.doesNotThrow(() => finalBody(config, level), apiType);
    }
  }
});
