import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseProviderPresetInput,
  ProviderPresetInputError,
} from "../src/store/providerPresetInput.js";

const VALID = {
  name: "内网 Qwen",
  apiType: "openai-chat-completions",
  baseUrl: "http://10.0.0.5:18112/v1",
  modelIds: ["qwen-27b"],
};

function rejects(override: Record<string, unknown>, pattern: RegExp, label: string): void {
  assert.throws(
    () => parseProviderPresetInput({ ...VALID, ...override }),
    (error: unknown) => {
      assert.ok(error instanceof ProviderPresetInputError, `${label}: 应为输入校验错误`);
      assert.match(error.message, pattern, label);
      return true;
    },
    label,
  );
}

describe("推荐模型配置输入校验", () => {
  it("规范化：名称与地址去空白、去末尾斜杠，默认模型取第一个，未给 Key 时保持 undefined", () => {
    const parsed = parseProviderPresetInput({
      ...VALID,
      name: "  内网 Qwen  ",
      baseUrl: "  http://10.0.0.5:18112/v1//  ",
      modelIds: [" qwen-27b ", "qwen-7b"],
    });
    assert.deepEqual(parsed, {
      name: "内网 Qwen",
      apiType: "openai-chat-completions",
      baseUrl: "http://10.0.0.5:18112/v1",
      modelIds: ["qwen-27b", "qwen-7b"],
      defaultModelId: "qwen-27b",
      apiKey: undefined,
    });
  });

  it("三种协议与 https 地址均被接受，显式默认模型与 Key 原样保留", () => {
    for (const apiType of ["openai-chat-completions", "openai-responses", "anthropic-messages"]) {
      const parsed = parseProviderPresetInput({
        ...VALID,
        apiType,
        baseUrl: "https://llm.internal.example/v1",
        modelIds: ["a", "b"],
        defaultModelId: "b",
        apiKey: "sk-internal-0001",
      });
      assert.equal(parsed.apiType, apiType);
      assert.equal(parsed.defaultModelId, "b");
      assert.equal(parsed.apiKey, "sk-internal-0001");
    }
  });

  it("apiKey 为 null 表示清除", () => {
    assert.equal(parseProviderPresetInput({ ...VALID, apiKey: null }).apiKey, null);
  });

  it("请求体不是对象时拒绝", () => {
    for (const body of [null, "x", 1, [], undefined]) {
      assert.throws(() => parseProviderPresetInput(body), ProviderPresetInputError);
    }
  });

  it("名称：缺失、空白、超过 64 个字符或含控制字符时拒绝", () => {
    rejects({ name: undefined }, /名称/, "缺失");
    rejects({ name: "   " }, /名称/, "空白");
    rejects({ name: "名".repeat(65) }, /名称/, "过长");
    rejects({ name: "a\nb" }, /名称/, "控制字符");
    assert.equal(parseProviderPresetInput({ ...VALID, name: "名".repeat(64) }).name.length, 64);
  });

  it("协议：不在枚举内时拒绝", () => {
    rejects({ apiType: "gemini" }, /协议/, "未知协议");
    rejects({ apiType: undefined }, /协议/, "缺失");
  });

  it("接口地址：空、非 http(s)、无法解析、带用户名密码或片段时拒绝", () => {
    rejects({ baseUrl: "" }, /接口地址/, "空");
    rejects({ baseUrl: "ftp://10.0.0.5/v1" }, /接口地址/, "非 http(s)");
    rejects({ baseUrl: "10.0.0.5:18112/v1" }, /接口地址/, "无协议头");
    rejects({ baseUrl: "http://user:pass@10.0.0.5/v1" }, /接口地址/, "含凭据");
    rejects({ baseUrl: "http://10.0.0.5/v1#frag" }, /接口地址/, "含片段");
  });

  it("模型列表：缺失、为空、超过 50 个、重复、空白项、过长或含控制字符时拒绝", () => {
    rejects({ modelIds: undefined }, /模型/, "缺失");
    rejects({ modelIds: [] }, /模型/, "为空");
    rejects({ modelIds: Array.from({ length: 51 }, (_, index) => `m${index}`) }, /模型/, "过多");
    rejects({ modelIds: ["a", "a"] }, /重复/, "重复");
    rejects({ modelIds: ["a", "  "] }, /模型/, "空白项");
    rejects({ modelIds: [1] }, /模型/, "非字符串");
    rejects({ modelIds: ["x".repeat(201)] }, /模型/, "过长");
    rejects({ modelIds: ["a\tb"] }, /模型/, "控制字符");
    assert.equal(
      parseProviderPresetInput({
        ...VALID,
        modelIds: Array.from({ length: 50 }, (_, index) => `m${index}`),
      }).modelIds.length,
      50,
    );
  });

  it("默认模型：不在模型列表内时拒绝", () => {
    rejects({ defaultModelId: "missing" }, /默认模型/, "不在列表");
    rejects({ defaultModelId: 3 }, /默认模型/, "非字符串");
  });

  it("Key：空字符串、含空白、含控制字符、超过 512 个字符或类型错误时拒绝", () => {
    rejects({ apiKey: "" }, /Key/, "空字符串");
    rejects({ apiKey: "   " }, /Key/, "空白");
    rejects({ apiKey: "sk abc" }, /Key/, "含空格");
    rejects({ apiKey: "sk-abc\r\nx" }, /Key/, "含换行");
    rejects({ apiKey: "k".repeat(513) }, /Key/, "过长");
    rejects({ apiKey: 123 }, /Key/, "非字符串");
    assert.equal(
      parseProviderPresetInput({ ...VALID, apiKey: "k".repeat(512) }).apiKey?.length,
      512,
    );
  });
});
