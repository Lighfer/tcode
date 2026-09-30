import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProviderPresetEntry } from "../src/api/types.js";
import {
  buildPresetPayload,
  emptyPresetForm,
  formFromPreset,
  parseModelIdsText,
  type PresetFormValues,
} from "../src/lib/presetForm.js";

function form(override: Partial<PresetFormValues> = {}): PresetFormValues {
  return {
    ...emptyPresetForm(),
    name: "内网 Qwen",
    baseUrl: "http://10.0.0.5:18112/v1",
    modelIdsText: "qwen-27b\nqwen-7b",
    ...override,
  };
}

function issueOf(override: Partial<PresetFormValues>): string | undefined {
  const result = buildPresetPayload(form(override));
  return result.ok ? undefined : result.issue;
}

describe("推荐模型表单：模型 ID 解析", () => {
  it("按换行与逗号拆分，去空白、去空项、去重并保持顺序", () => {
    assert.deepEqual(parseModelIdsText(" a \n\nb, c ,a\r\n d"), ["a", "b", "c", "d"]);
    assert.deepEqual(parseModelIdsText("   \n ,, "), []);
  });
});

describe("推荐模型表单：生成请求体", () => {
  it("合法输入：不填 Key 时省略 apiKey，默认模型取所选项", () => {
    const result = buildPresetPayload(form({ defaultModelId: "qwen-7b" }));
    assert.deepEqual(result, {
      ok: true,
      payload: {
        name: "内网 Qwen",
        apiType: "openai-chat-completions",
        baseUrl: "http://10.0.0.5:18112/v1",
        modelIds: ["qwen-27b", "qwen-7b"],
        defaultModelId: "qwen-7b",
      },
    });
  });

  it("所选默认模型已不在列表内时回落到第一个", () => {
    const result = buildPresetPayload(form({ defaultModelId: "removed" }));
    assert.ok(result.ok);
    assert.equal(result.payload.defaultModelId, "qwen-27b");
  });

  it("填写 Key 时带上字符串，勾选清除时带 null，清除优先于输入", () => {
    const withKey = buildPresetPayload(form({ apiKey: "sk-internal-0001" }));
    assert.ok(withKey.ok);
    assert.equal(withKey.payload.apiKey, "sk-internal-0001");

    const cleared = buildPresetPayload(form({ apiKey: "sk-internal-0001", clearApiKey: true }));
    assert.ok(cleared.ok);
    assert.equal(cleared.payload.apiKey, null);
  });

  it("名称与地址去除首尾空白", () => {
    const result = buildPresetPayload(form({ name: "  内网  ", baseUrl: "  http://h/v1  " }));
    assert.ok(result.ok);
    assert.equal(result.payload.name, "内网");
    assert.equal(result.payload.baseUrl, "http://h/v1");
  });
});

describe("推荐模型表单：本地预检", () => {
  it("名称为空或超过 64 个字符", () => {
    assert.equal(issueOf({ name: "   " }), "name");
    assert.equal(issueOf({ name: "名".repeat(65) }), "name");
    assert.equal(issueOf({ name: "名".repeat(64) }), undefined);
  });

  it("接口地址为空、非 http(s)、无法解析、含凭据或片段", () => {
    for (const baseUrl of [
      "",
      "ftp://h/v1",
      "not a url",
      "10.0.0.5:18112/v1",
      "http://u:p@h/v1",
      "http://h/v1#x",
    ]) {
      assert.equal(issueOf({ baseUrl }), "baseUrl", baseUrl);
    }
    assert.equal(issueOf({ baseUrl: "https://llm.internal.example/v1/" }), undefined);
  });

  it("模型为空或超过 50 个", () => {
    assert.equal(issueOf({ modelIdsText: " \n " }), "models");
    const fifty = Array.from({ length: 50 }, (_, index) => `m${index}`).join("\n");
    assert.equal(issueOf({ modelIdsText: fifty }), undefined);
    assert.equal(issueOf({ modelIdsText: `${fifty}\nextra` }), "models");
  });

  it("Key 含空白或超过 512 个字符；勾选清除时不再校验输入框", () => {
    assert.equal(issueOf({ apiKey: "sk abc" }), "apiKey");
    assert.equal(issueOf({ apiKey: "k".repeat(513) }), "apiKey");
    assert.equal(issueOf({ apiKey: "sk abc", clearApiKey: true }), undefined);
  });
});

describe("推荐模型表单：由已有配置还原", () => {
  const preset: ProviderPresetEntry = {
    id: "id-1",
    name: "内网 Qwen",
    apiType: "anthropic-messages",
    baseUrl: "http://10.0.0.5:18112",
    modelIds: ["a", "b"],
    defaultModelId: "b",
    hasApiKey: true,
    apiKeyHint: "••••abcd",
    createdAt: 1,
    updatedAt: 2,
  };

  it("Key 输入框留空（Hub 不回显 Key），模型逐行展示", () => {
    assert.deepEqual(formFromPreset(preset), {
      name: "内网 Qwen",
      apiType: "anthropic-messages",
      baseUrl: "http://10.0.0.5:18112",
      modelIdsText: "a\nb",
      defaultModelId: "b",
      apiKey: "",
      clearApiKey: false,
    });
  });
});
