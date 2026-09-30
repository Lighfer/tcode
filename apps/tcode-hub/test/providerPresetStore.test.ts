import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { parseProviderPresetInput } from "../src/store/providerPresetInput.js";
import {
  ProviderPresetConflictError,
  toAdminPreset,
  toClientPreset,
} from "../src/store/providerPresets.js";
import { createTestHub, type TestHub } from "./helpers.js";

function input(name: string, extra: Record<string, unknown> = {}) {
  return parseProviderPresetInput({
    name,
    apiType: "openai-chat-completions",
    baseUrl: "http://10.0.0.5:18112/v1",
    modelIds: ["qwen-27b", "qwen-7b"],
    ...extra,
  });
}

describe("推荐模型配置存储", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("数据库结构版本不低于 4，空库没有推荐配置", () => {
    const version = testHub.hub.db.prepare("PRAGMA user_version").get() as { user_version: number };
    assert.ok(version.user_version >= 4);
    assert.deepEqual(testHub.hub.providerPresets.list(), []);
    assert.equal(testHub.hub.providerPresets.count(), 0);
  });

  it("创建后生成 UUID 与时间戳，Key 缺省为 null，按创建先后排序", () => {
    const first = testHub.hub.providerPresets.create(input("乙"));
    const second = testHub.hub.providerPresets.create(input("甲", { apiKey: "sk-internal-0001" }));
    assert.match(first.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(first.apiKey, null);
    assert.equal(second.apiKey, "sk-internal-0001");
    assert.equal(first.createdAt, first.updatedAt);
    assert.deepEqual(
      testHub.hub.providerPresets.list().map((preset) => preset.name),
      ["乙", "甲"],
    );
    assert.equal(testHub.hub.providerPresets.count(), 2);
  });

  it("模型列表与默认模型往返保持一致", () => {
    const created = testHub.hub.providerPresets.create(
      input("内网", { defaultModelId: "qwen-7b" }),
    );
    const [stored] = testHub.hub.providerPresets.list();
    assert.deepEqual(stored?.modelIds, ["qwen-27b", "qwen-7b"]);
    assert.equal(stored?.defaultModelId, "qwen-7b");
    assert.equal(stored?.id, created.id);
  });

  it("名称不区分英文字母大小写，重复创建或改名都报冲突且原数据不变", () => {
    const base = testHub.hub.providerPresets.create(input("Intranet"));
    testHub.hub.providerPresets.create(input("Other"));
    assert.throws(
      () => testHub.hub.providerPresets.create(input("INTRANET")),
      ProviderPresetConflictError,
    );
    assert.throws(
      () => testHub.hub.providerPresets.update(base.id, input("other")),
      ProviderPresetConflictError,
    );
    assert.deepEqual(
      testHub.hub.providerPresets.list().map((preset) => preset.name),
      ["Intranet", "Other"],
    );
    assert.equal(testHub.hub.providerPresets.update(base.id, input("INTRANET"))?.name, "INTRANET");
  });

  it("更新整体替换字段并保持创建时间与排序；不存在的 id 返回 undefined", () => {
    const first = testHub.hub.providerPresets.create(input("甲"));
    testHub.hub.providerPresets.create(input("乙"));
    const updated = testHub.hub.providerPresets.update(
      first.id,
      input("甲改", { baseUrl: "https://llm.internal.example/v1", modelIds: ["only"] }),
    );
    assert.equal(updated?.name, "甲改");
    assert.equal(updated?.baseUrl, "https://llm.internal.example/v1");
    assert.deepEqual(updated?.modelIds, ["only"]);
    assert.equal(updated?.defaultModelId, "only");
    assert.equal(updated?.createdAt, first.createdAt);
    assert.ok((updated?.updatedAt ?? 0) >= first.updatedAt);
    assert.deepEqual(
      testHub.hub.providerPresets.list().map((preset) => preset.name),
      ["甲改", "乙"],
    );
    assert.equal(testHub.hub.providerPresets.update("missing", input("x")), undefined);
  });

  it("更新时 Key 缺省保持、null 清除、字符串覆盖", () => {
    const created = testHub.hub.providerPresets.create(input("甲", { apiKey: "sk-original-0001" }));
    const keep = testHub.hub.providerPresets.update(created.id, input("甲"));
    assert.equal(keep?.apiKey, "sk-original-0001");
    const replaced = testHub.hub.providerPresets.update(
      created.id,
      input("甲", { apiKey: "sk-replaced-0002" }),
    );
    assert.equal(replaced?.apiKey, "sk-replaced-0002");
    const cleared = testHub.hub.providerPresets.update(created.id, input("甲", { apiKey: null }));
    assert.equal(cleared?.apiKey, null);
    assert.equal(testHub.hub.providerPresets.list()[0]?.apiKey, null);
  });

  it("删除返回是否存在", () => {
    const created = testHub.hub.providerPresets.create(input("甲"));
    assert.equal(testHub.hub.providerPresets.remove(created.id), true);
    assert.equal(testHub.hub.providerPresets.remove(created.id), false);
    assert.equal(testHub.hub.providerPresets.count(), 0);
  });

  it("客户端视图含 Key 明文，管理视图只含 hasApiKey 与脱敏提示", () => {
    const long = testHub.hub.providerPresets.create(input("长 Key", { apiKey: "sk-abcdefghijkl" }));
    const short = testHub.hub.providerPresets.create(input("短 Key", { apiKey: "short-key-1" }));
    const none = testHub.hub.providerPresets.create(input("无 Key"));

    assert.deepEqual(toClientPreset(long), {
      id: long.id,
      name: "长 Key",
      apiType: "openai-chat-completions",
      baseUrl: "http://10.0.0.5:18112/v1",
      apiKey: "sk-abcdefghijkl",
      modelIds: ["qwen-27b", "qwen-7b"],
      defaultModelId: "qwen-27b",
    });
    assert.equal(toClientPreset(none).apiKey, null);

    const adminLong = toAdminPreset(long);
    assert.equal(adminLong.hasApiKey, true);
    assert.equal(adminLong.apiKeyHint, "••••ijkl");
    assert.equal("apiKey" in adminLong, false);
    assert.equal(toAdminPreset(short).apiKeyHint, "••••");
    assert.equal(toAdminPreset(none).hasApiKey, false);
    assert.equal(toAdminPreset(none).apiKeyHint, null);
  });
});
