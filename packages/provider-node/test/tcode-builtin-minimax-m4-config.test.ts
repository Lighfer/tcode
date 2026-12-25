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

const FIVE_LEVELS = ["low", "medium", "high", "xhigh", "max"];
const DISABLE_LEVEL = /^(disabled|none|off)$/i;

type BodyStyle = "adaptive" | "effort" | "tokenhub";
const M4_ENTRY_DETAILS: Record<
  string,
  { readonly video: boolean; readonly json: boolean; readonly bodyStyle: BodyStyle }
> = {
  minimax: { video: true, json: false, bodyStyle: "adaptive" },
  "minimax-m-plan-cn": { video: true, json: false, bodyStyle: "adaptive" },
  openrouter: { video: true, json: true, bodyStyle: "effort" },
  "opencode-go-messages": { video: false, json: false, bodyStyle: "adaptive" },
  "tencent-tokenhub-cn": { video: true, json: false, bodyStyle: "tokenhub" },
};
const M31_FLASH_ENTRY_DETAILS: Record<
  string,
  {
    readonly contextWindow: number;
    readonly video: boolean;
    readonly json: boolean;
    readonly bodyStyle: BodyStyle;
  }
> = {
  minimax: { contextWindow: 1000000, video: true, json: false, bodyStyle: "adaptive" },
  "minimax-m-plan-cn": {
    contextWindow: 1000000,
    video: true,
    json: false,
    bodyStyle: "adaptive",
  },
  openrouter: { contextWindow: 1048576, video: true, json: true, bodyStyle: "effort" },
  "opencode-go-messages": {
    contextWindow: 1000000,
    video: true,
    json: false,
    bodyStyle: "adaptive",
  },
  "tencent-tokenhub-cn": {
    contextWindow: 1000000,
    video: true,
    json: false,
    bodyStyle: "tokenhub",
  },
  "tencent-tokenhub-intl": {
    contextWindow: 1000000,
    video: true,
    json: false,
    bodyStyle: "tokenhub",
  },
};

const isM4 = (modelId: string) => {
  const tail = modelId.split("/").at(-1);
  return tail !== undefined && /^minimax-m4$/i.test(tail);
};
const isM31Flash = (modelId: string) => {
  const tail = modelId.split("/").at(-1);
  return tail !== undefined && /^minimax-m3\.1-flash$/i.test(tail);
};
const isMiniMax = (modelId: string) => /minimax/i.test(modelId);

const entries = templates.entries().map(([id, template]) => ({
  id,
  input: {
    providerId: "custom",
    templateId: id,
    apiType: template.config.api?.type,
    baseUrl: template.config.api?.baseUrl,
  },
  models: template.config.builtinModelIds ?? [],
}));

function resolveIn(entry: (typeof entries)[number], modelId: string): ModelConfigObject {
  return rules.resolve({ ...entry.input, modelId }).toJSON();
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

function expectedBody(style: BodyStyle, level: string, maxOutputTokens: number): unknown {
  switch (style) {
    case "adaptive":
      return {
        thinking: { type: "adaptive" },
        output_config: { effort: level },
        max_tokens: maxOutputTokens,
      };
    case "effort":
      return {
        output_config: { effort: level },
        max_tokens: maxOutputTokens,
      };
    case "tokenhub":
      return {
        reasoning_effort: level,
        reasoning_split: true,
        max_tokens: maxOutputTokens,
      };
  }
}

test("每个内置 MiniMax M4 入口保持记录的能力且不可关闭 thinking", () => {
  let found = 0;
  for (const entry of entries) {
    for (const modelId of entry.models.filter(isM4)) {
      found += 1;
      const where = `${entry.id} / ${modelId}`;
      const config = resolveIn(entry, modelId);
      assert.equal(config.enabled, true, where);
      assert.equal(config.properties?.contextWindow, 1000000, where);
      assert.equal(config.optionSpecs?.maxOutputTokens?.max, 262144, where);
      assert.equal(config.properties?.inputFormat?.supportsImage, true, where);
      assert.equal(config.properties?.inputFormat?.supportsPdf, false, where);
      assert.equal(config.properties?.supportsToolCall, true, where);
      assert.deepEqual(config.optionSpecs?.reasoningLevel?.values, FIVE_LEVELS, where);
      const detail = M4_ENTRY_DETAILS[entry.id];
      if (detail) {
        assert.equal(config.properties?.inputFormat?.supportsVideo, detail.video, where);
        assert.equal(config.properties?.supportsJsonSchemaOutput, detail.json, where);
      }
      for (const level of FIVE_LEVELS) {
        const body = finalBody(config, level);
        assert.equal(JSON.stringify(body).includes('"disabled"'), false, where);
        if (detail) assert.deepEqual(body, expectedBody(detail.bodyStyle, level, 262144), where);
      }
    }
  }
  assert.ok(found > 0);
});

test("每个启用的 MiniMax M3.1 Flash 入口保持记录的能力且不可关闭 thinking", () => {
  let found = 0;
  for (const entry of entries) {
    for (const modelId of entry.models.filter(isM31Flash)) {
      if (entry.id === "opencode-go-chat") continue;
      found += 1;
      const where = `${entry.id} / ${modelId}`;
      const config = resolveIn(entry, modelId);
      assert.equal(config.enabled, true, where);
      assert.equal(config.optionSpecs?.maxOutputTokens?.max, 524288, where);
      assert.equal(config.properties?.inputFormat?.supportsImage, true, where);
      assert.equal(config.properties?.inputFormat?.supportsPdf, false, where);
      assert.equal(config.properties?.supportsToolCall, true, where);
      assert.deepEqual(config.optionSpecs?.reasoningLevel?.values, FIVE_LEVELS, where);
      const detail = M31_FLASH_ENTRY_DETAILS[entry.id];
      if (detail) {
        assert.equal(config.properties?.contextWindow, detail.contextWindow, where);
        assert.equal(config.properties?.inputFormat?.supportsVideo, detail.video, where);
        assert.equal(config.properties?.supportsJsonSchemaOutput, detail.json, where);
      } else {
        assert.ok((config.properties?.contextWindow ?? 0) >= 1000000, `${where} 上下文窗口不足 1M`);
      }
      for (const level of FIVE_LEVELS) {
        const body = finalBody(config, level);
        assert.equal(JSON.stringify(body).includes('"disabled"'), false, where);
        if (detail) assert.deepEqual(body, expectedBody(detail.bodyStyle, level, 524288), where);
      }
    }
  }
  assert.ok(found > 0);
});

test("启用 M4 或 M3.1 Flash 的入口默认关闭其他 MiniMax 模型", () => {
  for (const entry of entries) {
    const enabled = entry.models.filter(
      (modelId) => isMiniMax(modelId) && resolveIn(entry, modelId).enabled === true,
    );
    if (!enabled.some((modelId) => isM4(modelId) || isM31Flash(modelId))) continue;
    assert.deepEqual(
      enabled.filter((modelId) => !isM4(modelId) && !isM31Flash(modelId)),
      [],
      entry.id,
    );
  }
});

test("Go 的 MiniMax 新配置位于 Messages 模板，旧 Chat 成员仅默认关闭且不可关闭 thinking", () => {
  const find = (templateId: string) => {
    const entry = entries.find((candidate) => candidate.id === templateId);
    assert.ok(entry, `找不到模板: ${templateId}`);
    return entry;
  };
  const messages = find("opencode-go-messages");
  for (const modelId of ["minimax-m4", "minimax-m3.1-flash"]) {
    assert.ok(messages.models.includes(modelId), modelId);
    assert.equal(resolveIn(messages, modelId).enabled, true, modelId);
  }
  const chat = find("opencode-go-chat");
  assert.ok(chat.models.includes("minimax-m3.1-flash"));
  const chatConfig = resolveIn(chat, "minimax-m3.1-flash");
  assert.equal(chatConfig.enabled, false);
  assert.equal(
    chatConfig.optionSpecs?.reasoningLevel?.values?.some((level) => DISABLE_LEVEL.test(level)),
    false,
  );
});
