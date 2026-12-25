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

const FIVE = ["low", "medium", "high", "xhigh", "max"];
const LHM = ["low", "high", "max"];
const SITES = {
  "tencent-tokenhub-cn": {
    cn: true,
    baseUrl: "https://tokenhub.tencentmaas.com/v1",
  },
  "tencent-tokenhub-intl": {
    cn: false,
    baseUrl: "https://tokenhub-intl.tencentmaas.com/v1",
  },
} as const;

type MapKind = "effort" | "minimax" | "deepseek" | "mimo";

interface TokenHubModelSpec {
  readonly modelId: string;
  readonly contextWindow: number;
  readonly maxOutputTokens: number;
  readonly image: boolean;
  readonly video: boolean;
  readonly levels: readonly string[];
  readonly mapKind: MapKind;
}

const spec = (cn: boolean): readonly TokenHubModelSpec[] => {
  const models: TokenHubModelSpec[] = [];
  if (cn) {
    models.push({
      modelId: "minimax-m4",
      contextWindow: 1000000,
      maxOutputTokens: 262144,
      image: true,
      video: true,
      levels: FIVE,
      mapKind: "minimax",
    });
  }
  models.push(
    {
      modelId: "minimax-m3.1-flash",
      contextWindow: 1000000,
      maxOutputTokens: 524288,
      image: true,
      video: true,
      levels: FIVE,
      mapKind: "minimax",
    },
    {
      modelId: "glm-5.4",
      contextWindow: 500000,
      maxOutputTokens: 128000,
      image: true,
      video: true,
      levels: LHM,
      mapKind: "effort",
    },
    {
      modelId: "glm-5.3",
      contextWindow: 500000,
      maxOutputTokens: 128000,
      image: false,
      video: false,
      levels: LHM,
      mapKind: "effort",
    },
    {
      modelId: "glm-5.3-flash",
      contextWindow: 1000000,
      maxOutputTokens: 128000,
      image: true,
      video: true,
      levels: LHM,
      mapKind: "effort",
    },
    {
      modelId: "glm-5.3-flashx",
      contextWindow: 1000000,
      maxOutputTokens: 128000,
      image: true,
      video: true,
      levels: LHM,
      mapKind: "effort",
    },
    {
      modelId: "kimi-k3.1-pro",
      contextWindow: 1000000,
      maxOutputTokens: 131072,
      image: true,
      video: false,
      levels: LHM,
      mapKind: "effort",
    },
    {
      modelId: "kimi-k3.1-pro-highspeed",
      contextWindow: 1000000,
      maxOutputTokens: 131072,
      image: true,
      video: false,
      levels: LHM,
      mapKind: "effort",
    },
    {
      modelId: "kimi-k3",
      contextWindow: 1000000,
      maxOutputTokens: 131072,
      image: cn,
      video: false,
      levels: LHM,
      mapKind: "effort",
    },
    {
      modelId: "deepseek-v4.1-flash",
      contextWindow: 1000000,
      maxOutputTokens: 384000,
      image: true,
      video: false,
      levels: ["disabled", ...LHM],
      mapKind: "deepseek",
    },
    {
      modelId: "deepseek-v4-pro",
      contextWindow: 1000000,
      maxOutputTokens: 384000,
      image: false,
      video: false,
      levels: ["disabled", ...LHM],
      mapKind: "deepseek",
    },
    {
      modelId: "mimo-v2.6-pro",
      contextWindow: 1000000,
      maxOutputTokens: 131072,
      image: true,
      video: true,
      levels: ["disabled", "enabled"],
      mapKind: "mimo",
    },
    {
      modelId: "mimo-v2.6-flash",
      contextWindow: 1000000,
      maxOutputTokens: 131072,
      image: true,
      video: true,
      levels: ["disabled", "enabled"],
      mapKind: "mimo",
    },
    {
      modelId: cn ? "step-5" : "step-5-preview",
      contextWindow: 1000000,
      maxOutputTokens: 64000,
      image: true,
      video: false,
      levels: ["low", "medium", "high"],
      mapKind: "effort",
    },
  );
  return models;
};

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

function expectedBody(mapKind: MapKind, level: string, maxOutputTokens: number): unknown {
  switch (mapKind) {
    case "effort":
      return { reasoning_effort: level, max_tokens: maxOutputTokens };
    case "minimax":
      return {
        reasoning_effort: level,
        reasoning_split: true,
        max_tokens: maxOutputTokens,
      };
    case "deepseek":
      return level === "disabled"
        ? { thinking: { type: "disabled" }, max_tokens: maxOutputTokens }
        : {
            thinking: { type: "enabled" },
            reasoning_effort: level,
            max_tokens: maxOutputTokens,
          };
    case "mimo":
      return {
        thinking: { type: level === "enabled" ? "enabled" : "disabled" },
        max_tokens: maxOutputTokens,
      };
  }
}

for (const [templateId, site] of Object.entries(SITES)) {
  test(`${templateId} 的每个 TokenHub 型号配置与最终映射体符合约定`, () => {
    const template = templates.get(templateId);
    assert.ok(template, `找不到模板: ${templateId}`);
    assert.equal(template.config.api?.type, "openai-chat-completions", templateId);
    assert.equal(template.config.api?.baseUrl, site.baseUrl, templateId);
    assert.equal(template.config.access?.type, "api-key", templateId);
    const input = {
      providerId: "custom",
      templateId,
      apiType: template.config.api?.type,
      baseUrl: template.config.api?.baseUrl,
    };
    for (const model of spec(site.cn)) {
      const where = `${templateId} / ${model.modelId}`;
      assert.ok(template.config.builtinModelIds?.includes(model.modelId), where);
      const config = rules.resolve({ ...input, modelId: model.modelId }).toJSON();
      assert.equal(config.enabled, true, where);
      assert.equal(config.properties?.contextWindow, model.contextWindow, where);
      assert.deepEqual(
        config.properties?.inputFormat,
        {
          supportsText: true,
          supportsImage: model.image,
          supportsVideo: model.video,
          supportsAudio: false,
          supportsPdf: false,
        },
        where,
      );
      assert.equal(config.properties?.supportsToolCall, true, where);
      assert.equal(config.properties?.supportsJsonSchemaOutput, false, where);
      assert.equal(config.properties?.supportsNativeWebSearch, false, where);
      assert.deepEqual(config.optionSpecs?.reasoningLevel?.values, model.levels, where);
      assert.equal(config.optionSpecs?.maxOutputTokens?.max, model.maxOutputTokens, where);
      for (const level of model.levels) {
        assert.deepEqual(
          finalBody(config, level),
          expectedBody(model.mapKind, level, model.maxOutputTokens),
          where,
        );
      }
    }
  });
}

test("TokenHub 中国与国际站模板均已移除 hy4-preview", () => {
  for (const templateId of Object.keys(SITES)) {
    const template = templates.get(templateId);
    assert.ok(template, `找不到模板: ${templateId}`);
    assert.equal(template.config.builtinModelIds?.includes("hy4-preview"), false, templateId);
  }
});
