// 模型配置表单：从已有配置还原草稿，并只把与客户端内置值不同的参数写入提交内容。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProviderPresetEntry } from "../src/api/types.js";
import type { ModelParameters } from "../src/lib/modelRules/parameters.js";
import {
  MAX_MODEL_COUNT,
  addModels,
  buildPresetPayload,
  changeApiType,
  defaultThinkingByRules,
  emptyPresetForm,
  formFromConnection,
  formFromPreset,
  isValidModelId,
  removeModel,
  setModelSettings,
  splitModelIds,
  type PresetFormValues,
} from "../src/lib/presetForm.js";

const BUILTIN: ModelParameters = {
  enabled: true,
  contextWindow: 200_000,
  maxOutputTokens: 32_000,
  outputMap: '{"max_tokens": maxOutputTokens}',
  supportsImage: false,
  maxImages: null,
  supportsVideo: false,
  supportsAudio: false,
  supportsPdf: false,
  supportsToolCall: true,
  supportsJsonSchemaOutput: false,
  supportsNativeWebSearch: false,
  supportsMidConversationSystem: false,
  reasoningLevels: ["disabled", "enabled"],
  reasoningMap: '{"enable_thinking": reasoningLevel == "enabled"}',
};
const builtinOf = () => BUILTIN;

const form = (patch: Partial<PresetFormValues> = {}): PresetFormValues => ({
  ...emptyPresetForm(),
  name: "内网千问",
  baseUrl: "http://10.0.0.5:8000/v1",
  modelIds: ["qwen3-32b"],
  defaultModelId: "qwen3-32b",
  ...patch,
});

const savedPreset: ProviderPresetEntry = {
  id: "p1",
  name: "已有配置",
  apiType: "anthropic-messages",
  baseUrl: "https://example.test/anthropic",
  modelIds: ["a", "b"],
  defaultModelId: "b",
  hasApiKey: true,
  apiKeyHint: "…abcd",
  createdAt: 1,
  updatedAt: 2,
  modelSettings: { a: { contextWindow: 65_536 } },
};

describe("草稿的初始状态", () => {
  it("新建草稿默认标准对话接口，没有模型与参数", () => {
    const values = emptyPresetForm();
    assert.equal(values.apiType, "openai-chat-completions");
    assert.deepEqual(values.modelIds, []);
    assert.equal(values.modelSettings.size, 0);
    assert.equal(values.apiKey, "");
  });

  it("从已有配置还原：密钥不回显，模型参数按模型保存为覆盖值", () => {
    const values = formFromPreset(savedPreset);
    assert.equal(values.apiKey, "");
    assert.equal(values.clearApiKey, false);
    assert.deepEqual(values.modelIds, ["a", "b"]);
    assert.equal(values.defaultModelId, "b");
    assert.deepEqual(values.modelSettings.get("a"), { contextWindow: 65_536 });
    assert.equal(values.modelSettings.has("b"), false);
  });

  it("复制已有配置只带走连接与模型清单，名称、密钥与模型参数留空", () => {
    const values = formFromConnection(savedPreset);
    assert.equal(values.name, "");
    assert.equal(values.apiType, "anthropic-messages");
    assert.equal(values.baseUrl, "https://example.test/anthropic");
    assert.deepEqual(values.modelIds, ["a", "b"]);
    assert.equal(values.defaultModelId, "b");
    assert.equal(values.apiKey, "");
    assert.equal(values.modelSettings.size, 0);
  });
});

describe("模型列表编辑", () => {
  it("输入文本按换行、逗号、空白拆分并去重", () => {
    assert.deepEqual(splitModelIds("a, b\nc  a，d；e"), ["a", "b", "c", "d", "e"]);
    assert.deepEqual(splitModelIds("  \n "), []);
  });

  it("模型 ID 需为 1–200 个字符且不含控制字符", () => {
    assert.equal(isValidModelId("Qwen/Qwen3-32B"), true);
    assert.equal(isValidModelId(""), false);
    assert.equal(isValidModelId("x".repeat(201)), false);
    assert.equal(isValidModelId("a\u0007b"), false);
  });

  it("追加模型：跳过已有的、不超过上限，空列表时第一个成为默认模型", () => {
    const first = addModels(emptyPresetForm(), ["a", "b", "a"]);
    assert.deepEqual(first.modelIds, ["a", "b"]);
    assert.equal(first.defaultModelId, "a");
    const again = addModels({ ...first, defaultModelId: "b" }, ["b", "c"]);
    assert.deepEqual(again.modelIds, ["a", "b", "c"]);
    assert.equal(again.defaultModelId, "b");
    const many = addModels(
      emptyPresetForm(),
      Array.from({ length: MAX_MODEL_COUNT + 5 }, (_, index) => `m${index}`),
    );
    assert.equal(many.modelIds.length, MAX_MODEL_COUNT);
  });

  it("移除模型同时移除其参数；移除默认模型时改用第一个剩余模型", () => {
    const values = form({
      modelIds: ["a", "b", "c"],
      defaultModelId: "b",
      modelSettings: new Map([
        ["a", { contextWindow: 1 }],
        ["b", { contextWindow: 2 }],
      ]),
    });
    const removed = removeModel(values, "b");
    assert.deepEqual(removed.modelIds, ["a", "c"]);
    assert.equal(removed.defaultModelId, "a");
    assert.deepEqual([...removed.modelSettings.keys()], ["a"]);
    assert.equal(removeModel(removed, "a").defaultModelId, "c");
    assert.equal(removeModel(removeModel(removed, "a"), "c").defaultModelId, "");
    assert.deepEqual([...values.modelSettings.keys()], ["a", "b"]);
  });

  it("保存模型参数：没有覆盖字段时移除记录，且不改动原草稿", () => {
    const values = form();
    const set = setModelSettings(values, "qwen3-32b", { contextWindow: 4096 });
    assert.deepEqual(set.modelSettings.get("qwen3-32b"), { contextWindow: 4096 });
    assert.equal(values.modelSettings.size, 0);
    assert.equal(setModelSettings(set, "qwen3-32b", {}).modelSettings.size, 0);
  });
});

describe("未识别模型的默认思考", () => {
  const NO_THINKING = { values: ["disabled"], map: "{}" };
  /** 以 known- 开头的视为客户端已识别，其余未识别。 */
  const defaultThinkingOf = defaultThinkingByRules({
    recognizes: ({ modelId }) => modelId.startsWith("known-"),
  });

  it("按客户端规则是否识别决定默认：未识别的为不支持，已识别的沿用客户端默认", () => {
    const identity = { apiType: "openai-chat-completions", baseUrl: "http://gw/v1" } as const;
    assert.deepEqual(defaultThinkingOf({ ...identity, modelId: "mystery" }), NO_THINKING);
    assert.equal(defaultThinkingOf({ ...identity, modelId: "known-a" }), undefined);
  });

  it("每次返回新对象，草稿之间不共享同一个覆盖值", () => {
    const identity = {
      modelId: "mystery",
      apiType: "openai-chat-completions",
      baseUrl: "http://gw/v1",
    } as const;
    assert.notEqual(defaultThinkingOf(identity), defaultThinkingOf(identity));
  });

  it("识别时使用草稿里的接口类型与地址", () => {
    const seen: unknown[] = [];
    const next = addModels(
      form({ apiType: "anthropic-messages", baseUrl: "https://gw.test/anthropic" }),
      ["m1"],
      defaultThinkingByRules({
        recognizes: (identity) => {
          seen.push(identity);
          return false;
        },
      }),
    );
    assert.deepEqual(seen, [
      { modelId: "m1", apiType: "anthropic-messages", baseUrl: "https://gw.test/anthropic" },
    ]);
    assert.deepEqual(next.modelSettings.get("m1"), { reasoningLevel: NO_THINKING });
  });

  it("追加模型时，未识别的新模型带上默认思考，已识别的不带", () => {
    const next = addModels(emptyPresetForm(), ["known-a", "mystery"], defaultThinkingOf);
    assert.equal(next.modelSettings.has("known-a"), false);
    assert.deepEqual(next.modelSettings.get("mystery"), { reasoningLevel: NO_THINKING });
  });

  it("不传默认思考时行为与原来一致", () => {
    assert.equal(addModels(emptyPresetForm(), ["mystery"]).modelSettings.size, 0);
  });

  it("已在列表里的模型保留原有设置，不被默认思考覆盖", () => {
    const base = setModelSettings(addModels(emptyPresetForm(), ["mystery"]), "mystery", {
      contextWindow: 65_536,
    });
    const next = addModels(base, ["mystery", "other"], defaultThinkingOf);
    assert.deepEqual(next.modelSettings.get("mystery"), { contextWindow: 65_536 });
    assert.deepEqual(next.modelSettings.get("other"), { reasoningLevel: NO_THINKING });
  });

  it("超过数量上限没有加入的模型不留下设置，也不改动原草稿", () => {
    const full = Array.from({ length: MAX_MODEL_COUNT }, (_, index) => `known-${index}`);
    const values = form({ modelIds: full, defaultModelId: full[0]! });
    const next = addModels(values, ["mystery"], defaultThinkingOf);
    assert.equal(next.modelIds.length, MAX_MODEL_COUNT);
    assert.equal(next.modelSettings.has("mystery"), false);
    assert.equal(values.modelSettings.size, 0);
  });

  it("更换接口类型清除了思考写法后，未识别模型回到默认思考，已识别模型不带", () => {
    const customThinking = { values: ["low"], map: '{"x": reasoningLevel}' };
    const values = form({
      modelIds: ["mystery", "known-a"],
      modelSettings: new Map([
        ["mystery", { contextWindow: 4096, reasoningLevel: customThinking }],
        ["known-a", { reasoningLevel: customThinking }],
      ]),
    });
    const { values: next, reset } = changeApiType(values, "anthropic-messages", defaultThinkingOf);
    assert.equal(reset, true);
    assert.deepEqual(next.modelSettings.get("mystery"), {
      contextWindow: 4096,
      reasoningLevel: NO_THINKING,
    });
    assert.equal(next.modelSettings.has("known-a"), false);
  });

  it("更换接口类型时，原本没有思考覆盖值的模型沿用原来的行为，不被改成不支持", () => {
    const values = form({ modelIds: ["mystery"] });
    const { values: next, reset } = changeApiType(values, "openai-responses", defaultThinkingOf);
    assert.equal(reset, false);
    assert.equal(next.modelSettings.has("mystery"), false);
  });

  it("接口类型没有变化时不套用默认思考", () => {
    const values = form({
      modelIds: ["mystery"],
      modelSettings: new Map([["mystery", { reasoningLevel: { values: ["low"] } }]]),
    });
    assert.equal(changeApiType(values, values.apiType, defaultThinkingOf).values, values);
  });

  it("复制已有配置的连接与模型清单时，未识别的模型同样套用默认思考，其余参数仍不复制", () => {
    const values = formFromConnection(
      { ...savedPreset, modelIds: ["known-a", "mystery"], defaultModelId: "mystery" },
      defaultThinkingOf,
    );
    assert.equal(values.modelSettings.has("known-a"), false);
    assert.deepEqual(values.modelSettings.get("mystery"), { reasoningLevel: NO_THINKING });
    assert.equal(values.defaultModelId, "mystery");
  });

  it("打开已保存的配置不套用默认思考：没有思考覆盖值的未识别模型保持原样", () => {
    const values = formFromPreset({ ...savedPreset, modelIds: ["mystery"], modelSettings: {} });
    assert.equal(values.modelSettings.size, 0);
  });
});

describe("更换接口类型", () => {
  it("只清除与接口类型绑定的思考与输出长度写法，其余覆盖值保留", () => {
    const values = form({
      modelIds: ["a", "b", "c"],
      modelSettings: new Map([
        [
          "a",
          {
            contextWindow: 4096,
            reasoningLevel: { values: ["low"], map: '{"x": reasoningLevel}' },
          },
        ],
        ["b", { maxOutputTokens: { max: 2048, map: '{"max_tokens": maxOutputTokens}' } }],
        ["c", { reasoningLevel: { values: ["low"] } }],
      ]),
    });
    const { values: next, reset } = changeApiType(values, "anthropic-messages");
    assert.equal(reset, true);
    assert.equal(next.apiType, "anthropic-messages");
    assert.deepEqual(next.modelSettings.get("a"), { contextWindow: 4096 });
    assert.deepEqual(next.modelSettings.get("b"), { maxOutputTokens: { max: 2048 } });
    assert.equal(next.modelSettings.has("c"), false);
    assert.deepEqual(values.modelSettings.get("a")?.reasoningLevel, {
      values: ["low"],
      map: '{"x": reasoningLevel}',
    });
  });

  it("没有这两项覆盖值，或类型未变化时不提示重置", () => {
    const values = form({ modelSettings: new Map([["qwen3-32b", { contextWindow: 4096 }]]) });
    assert.equal(changeApiType(values, "openai-responses").reset, false);
    const same = changeApiType(values, values.apiType);
    assert.equal(same.reset, false);
    assert.equal(same.values, values);
  });
});

describe("提交内容", () => {
  it("名称留空时按第一个模型自动命名", () => {
    const built = buildPresetPayload(form({ name: "  " }), builtinOf);
    assert.ok(built.ok);
    assert.equal(built.payload.name, "qwen3-32b 模型服务");
  });

  it("名称与地址去除首尾空白", () => {
    const built = buildPresetPayload(
      form({ name: "  内网  ", baseUrl: "  http://h/v1  " }),
      builtinOf,
    );
    assert.ok(built.ok);
    assert.equal(built.payload.name, "内网");
    assert.equal(built.payload.baseUrl, "http://h/v1");
  });

  it("基础字段按顺序校验并指出出错的项目", () => {
    const issue = (patch: Partial<PresetFormValues>) => {
      const built = buildPresetPayload(form(patch), builtinOf);
      return built.ok ? undefined : built.issue;
    };
    assert.equal(issue({ name: "x".repeat(65) }), "name");
    assert.equal(issue({ name: "x".repeat(64) }), undefined);
    for (const baseUrl of [
      "",
      "ftp://x",
      "not a url",
      "10.0.0.5:8000/v1",
      "http://u:p@h/v1",
      "http://h/v1#x",
    ]) {
      assert.equal(issue({ baseUrl }), "baseUrl", baseUrl);
    }
    assert.equal(issue({ baseUrl: "https://llm.internal.example/v1/" }), undefined);
    assert.equal(issue({ modelIds: [] }), "models");
    assert.equal(
      issue({ modelIds: Array.from({ length: 51 }, (_, index) => `m${index}`) }),
      "models",
    );
    assert.equal(issue({ apiKey: "a b" }), "apiKey");
    assert.equal(issue({ apiKey: "k".repeat(513) }), "apiKey");
    assert.equal(issue({ apiKey: "a b", clearApiKey: true }), undefined);
  });

  it("默认模型不在列表中时改用第一个模型", () => {
    const built = buildPresetPayload(
      form({ modelIds: ["a", "b"], defaultModelId: "zzz" }),
      builtinOf,
    );
    assert.ok(built.ok);
    assert.equal(built.payload.defaultModelId, "a");
  });

  it("只提交与内置值不同的参数，改回内置值的字段被剔除", () => {
    const settings = new Map([
      [
        "qwen3-32b",
        { contextWindow: 65_536, supportsToolCall: true, maxOutputTokens: { max: 32_000 } },
      ],
    ]);
    const built = buildPresetPayload(form({ modelSettings: settings }), builtinOf);
    assert.ok(built.ok);
    assert.deepEqual(built.payload.modelSettings, { "qwen3-32b": { contextWindow: 65_536 } });
  });

  it("没有任何差异时仍提交空对象，用来撤销已保存的覆盖值", () => {
    const settings = new Map([["qwen3-32b", { enabled: true }]]);
    const built = buildPresetPayload(form({ modelSettings: settings }), builtinOf);
    assert.ok(built.ok);
    assert.deepEqual(built.payload.modelSettings, {});
  });

  it("已移除的模型不再提交参数", () => {
    const settings = new Map([
      ["qwen3-32b", { contextWindow: 65_536 }],
      ["removed", { contextWindow: 1024 }],
    ]);
    const built = buildPresetPayload(form({ modelSettings: settings }), builtinOf);
    assert.ok(built.ok);
    assert.deepEqual(Object.keys(built.payload.modelSettings ?? {}), ["qwen3-32b"]);
  });

  it("参数不合法时指出具体模型，不提交", () => {
    const settings = new Map([["qwen3-32b", { contextWindow: -5 }]]);
    const built = buildPresetPayload(form({ modelSettings: settings }), builtinOf);
    assert.equal(built.ok, false);
    assert.equal(built.ok ? "" : built.issue, "parameters");
    assert.match(built.ok ? "" : (built.message ?? ""), /qwen3-32b/u);
  });

  it("模型 ID 与对象原型属性同名时仍按自有属性提交", () => {
    const settings = new Map([["__proto__", { contextWindow: 4096 }]]);
    const built = buildPresetPayload(
      form({ modelIds: ["__proto__"], defaultModelId: "__proto__", modelSettings: settings }),
      builtinOf,
    );
    assert.ok(built.ok);
    assert.equal(Object.hasOwn(built.payload.modelSettings ?? {}, "__proto__"), true);
  });

  it("访问密钥：清除传 null，填写传新值，留空则不提交", () => {
    const cleared = buildPresetPayload(form({ clearApiKey: true }), builtinOf);
    assert.ok(cleared.ok);
    assert.equal(cleared.payload.apiKey, null);
    const replaced = buildPresetPayload(form({ apiKey: "sk-test-value" }), builtinOf);
    assert.ok(replaced.ok);
    assert.equal(replaced.payload.apiKey, "sk-test-value");
    const kept = buildPresetPayload(form(), builtinOf);
    assert.ok(kept.ok);
    assert.equal("apiKey" in kept.payload, false);
  });
});
