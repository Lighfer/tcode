import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { callAdmin, createAdminTestHub, HUB_ORIGIN } from "./adminFixtures.js";
import type { TestHub } from "./helpers.js";

interface AdminPreset {
  id: string;
  name: string;
  apiType: string;
  baseUrl: string;
  modelIds: string[];
  defaultModelId: string;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  createdAt: number;
  updatedAt: number;
}

interface ClientPreset {
  id: string;
  name: string;
  apiType: string;
  baseUrl: string;
  apiKey: string | null;
  modelIds: string[];
  defaultModelId: string;
}

const PRESET = {
  name: "内网 Qwen",
  apiType: "openai-chat-completions",
  baseUrl: "http://10.0.0.5:18112/v1/",
  modelIds: ["qwen-27b", "qwen-7b"],
  defaultModelId: "qwen-7b",
  apiKey: "sk-internal-abcdefgh",
};

describe("推荐模型配置：客户端接口与管理接口", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const clientPresets = async () => {
    const response = await testHub.app.request(`${HUB_ORIGIN}/api/v1/client/provider-presets`);
    const body = (await response.json()) as {
      code: number;
      success: boolean;
      data: { presets: ClientPreset[] };
    };
    return { response, body };
  };

  const create = (json: unknown = PRESET) =>
    callAdmin<{ preset: AdminPreset }>(testHub, "POST", "/provider-presets", { json });

  it("未登记时客户端接口返回空数组，且免登录、不缓存", async () => {
    const { response, body } = await clientPresets();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(body.code, 0);
    assert.equal(body.success, true);
    assert.deepEqual(body.data.presets, []);
  });

  it("创建后客户端接口立即返回规范化数据与 Key 明文，管理响应不含 Key 明文", async () => {
    const created = await create();
    assert.equal(created.status, 200);
    const { preset } = created.body.data;
    assert.equal(preset.baseUrl, "http://10.0.0.5:18112/v1");
    assert.equal(preset.hasApiKey, true);
    assert.equal(preset.apiKeyHint, "••••efgh");
    assert.equal("apiKey" in preset, false);
    assert.equal(JSON.stringify(created.body).includes("sk-internal-abcdefgh"), false);

    const { body } = await clientPresets();
    assert.deepEqual(body.data.presets, [
      {
        id: preset.id,
        name: "内网 Qwen",
        apiType: "openai-chat-completions",
        baseUrl: "http://10.0.0.5:18112/v1",
        apiKey: "sk-internal-abcdefgh",
        modelIds: ["qwen-27b", "qwen-7b"],
        defaultModelId: "qwen-7b",
      },
    ]);
  });

  it("管理列表按创建先后返回，且不含 Key 明文", async () => {
    await create();
    await create({ ...PRESET, name: "第二个", apiKey: undefined });
    const listed = await callAdmin<{ presets: AdminPreset[] }>(testHub, "GET", "/provider-presets");
    assert.equal(listed.status, 200);
    assert.deepEqual(
      listed.body.data.presets.map((preset) => [preset.name, preset.hasApiKey]),
      [
        ["内网 Qwen", true],
        ["第二个", false],
      ],
    );
    assert.equal(JSON.stringify(listed.body).includes("sk-internal-abcdefgh"), false);
  });

  it("非法字段返回 400 且不入库", async () => {
    const cases: unknown[] = [
      { ...PRESET, apiType: "gemini" },
      { ...PRESET, baseUrl: "http://user:pass@10.0.0.5/v1" },
      { ...PRESET, modelIds: [] },
      { ...PRESET, defaultModelId: "missing" },
      { ...PRESET, apiKey: "has space" },
    ];
    for (const json of cases) {
      const result = await create(json);
      assert.equal(result.status, 400, JSON.stringify(json));
      assert.equal(result.body.success, false);
    }
    const notJson = await callAdmin(testHub, "POST", "/provider-presets", {
      body: "{oops",
      headers: { "content-type": "application/json" },
    });
    assert.equal(notJson.status, 400);
    assert.equal(testHub.hub.providerPresets.count(), 0);
  });

  it("同名（不区分英文字母大小写）创建返回 409，原配置不变", async () => {
    await create({ ...PRESET, name: "Intranet" });
    const duplicated = await create({ ...PRESET, name: "intranet" });
    assert.equal(duplicated.status, 409);
    assert.match(duplicated.body.msg, /同名/);
    assert.equal(testHub.hub.providerPresets.count(), 1);
  });

  it("更新：Key 缺省保持、null 清除、字符串覆盖；不存在 404；改成他人的名称 409", async () => {
    const { preset } = (await create()).body.data;
    const other = (await create({ ...PRESET, name: "另一个" })).body.data.preset;
    const { apiKey: _omitted, ...withoutKey } = PRESET;

    const kept = await callAdmin<{ preset: AdminPreset }>(
      testHub,
      "PUT",
      `/provider-presets/${preset.id}`,
      { json: { ...withoutKey, name: "内网 Qwen 改" } },
    );
    assert.equal(kept.status, 200);
    assert.equal(kept.body.data.preset.name, "内网 Qwen 改");
    assert.equal(kept.body.data.preset.hasApiKey, true);
    assert.equal((await clientPresets()).body.data.presets[0]?.apiKey, "sk-internal-abcdefgh");

    await callAdmin(testHub, "PUT", `/provider-presets/${preset.id}`, {
      json: { ...withoutKey, apiKey: "sk-replaced-0002-xyz" },
    });
    assert.equal((await clientPresets()).body.data.presets[0]?.apiKey, "sk-replaced-0002-xyz");

    const cleared = await callAdmin<{ preset: AdminPreset }>(
      testHub,
      "PUT",
      `/provider-presets/${preset.id}`,
      { json: { ...withoutKey, apiKey: null } },
    );
    assert.equal(cleared.body.data.preset.hasApiKey, false);
    assert.equal((await clientPresets()).body.data.presets[0]?.apiKey, null);

    const missing = await callAdmin(testHub, "PUT", "/provider-presets/missing", {
      json: withoutKey,
    });
    assert.equal(missing.status, 404);
    const clash = await callAdmin(testHub, "PUT", `/provider-presets/${other.id}`, {
      json: { ...withoutKey, name: "内网 QWEN" },
    });
    assert.equal(clash.status, 409);
    assert.equal(testHub.hub.providerPresets.list()[1]?.name, "另一个");
  });

  it("删除后客户端接口不再返回，重复删除 404", async () => {
    const { preset } = (await create()).body.data;
    const removed = await callAdmin<{ removed: boolean }>(
      testHub,
      "DELETE",
      `/provider-presets/${preset.id}`,
    );
    assert.equal(removed.status, 200);
    assert.deepEqual((await clientPresets()).body.data.presets, []);
    assert.equal(
      (await callAdmin(testHub, "DELETE", `/provider-presets/${preset.id}`)).status,
      404,
    );
  });

  it("管理接口需要凭据", async () => {
    for (const [method, path] of [
      ["GET", "/provider-presets"],
      ["POST", "/provider-presets"],
      ["PUT", "/provider-presets/x"],
      ["DELETE", "/provider-presets/x"],
    ] as const) {
      const result = await callAdmin(testHub, method, path, {
        credential: null,
        ...(method === "POST" || method === "PUT" ? { json: PRESET } : {}),
      });
      assert.equal(result.status, 401, `${method} ${path}`);
    }
  });

  it("概览统计推荐模型配置数量", async () => {
    await create();
    const overview = await callAdmin<{ counts: Record<string, number> }>(
      testHub,
      "GET",
      "/overview",
    );
    assert.equal(overview.body.data.counts.providerPresets, 1);
  });
});
