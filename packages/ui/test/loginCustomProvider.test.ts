import assert from "node:assert/strict";
import test from "node:test";
import {
  LOGIN_CUSTOM_API_KEY_PLACEHOLDER,
  connectLoginCustomProvider,
  fetchLoginCustomProviderModels,
  parseLoginCustomBaseUrl,
  type LoginCustomProviderDeps,
} from "../src/login/loginCustomProvider.js";

type Call = readonly [name: string, ...args: unknown[]];

function createDeps(overrides: Partial<LoginCustomProviderDeps> = {}) {
  const calls: Call[] = [];
  let created = 0;
  const deps: LoginCustomProviderDeps = {
    createPersonalProvider: async (input) => {
      calls.push(["create", input]);
      created += 1;
      return { providerId: `provider-${created}` };
    },
    deletePersonalProvider: async (providerId) => {
      calls.push(["delete", providerId]);
    },
    addPersonalModel: async (providerId, modelId, config, useRecommendedConfig) => {
      calls.push(["addModel", providerId, modelId, config, useRecommendedConfig]);
    },
    listRemoteProviderModels: async (providerId) => {
      calls.push(["list", providerId]);
      return { modelIds: ["Qwen3.8-27B", "bge-m3"] };
    },
    readModelId: async () => "Qwen3.8-27B",
    ensureConversationWorkspace: async () => ({ path: "/tmp/tcode-conversation" }),
    testModelConnectivity: async () => ({ success: true }),
    ...overrides,
  };
  return { deps, calls };
}

const baseInput = {
  providerName: "自定义（OpenAI 兼容）",
  baseUrl: "http://192.0.2.10:8000/v1",
  apiKey: "",
  modelId: "Qwen3.8-27B",
  previousProviderId: null,
} as const;

test("接口地址去掉首尾空白和末尾斜杠", () => {
  assert.deepEqual(parseLoginCustomBaseUrl("  http://192.0.2.10:8000/v1/  "), {
    ok: true,
    baseUrl: "http://192.0.2.10:8000/v1",
  });
  assert.deepEqual(parseLoginCustomBaseUrl("https://api.example.com/v1//"), {
    ok: true,
    baseUrl: "https://api.example.com/v1",
  });
});

test("接口地址为空或不是 http(s) 地址时判为无效", () => {
  assert.deepEqual(parseLoginCustomBaseUrl("   "), { ok: false, reason: "empty-base-url" });
  assert.deepEqual(parseLoginCustomBaseUrl("192.0.2.10:8000"), {
    ok: false,
    reason: "invalid-base-url",
  });
  assert.deepEqual(parseLoginCustomBaseUrl("ftp://host/v1"), {
    ok: false,
    reason: "invalid-base-url",
  });
});

test("不填 Key 时用占位 Key 创建并按推荐配置添加模型，测通后保存成功", async () => {
  const { deps, calls } = createDeps();
  const result = await connectLoginCustomProvider(baseInput, deps);
  assert.deepEqual(result, {
    status: "saved",
    providerId: "provider-1",
    modelId: "Qwen3.8-27B",
  });
  assert.deepEqual(calls, [
    [
      "create",
      {
        providerName: "自定义（OpenAI 兼容）",
        initialConfig: {
          api: { type: "openai-chat-completions", baseUrl: "http://192.0.2.10:8000/v1" },
          access: { type: "api-key", apiKey: LOGIN_CUSTOM_API_KEY_PLACEHOLDER },
        },
      },
    ],
    ["addModel", "provider-1", "Qwen3.8-27B", {}, true],
  ]);
});

test("填写了 Key 时使用去掉空白后的 Key", async () => {
  const { deps, calls } = createDeps();
  await connectLoginCustomProvider({ ...baseInput, apiKey: "  sk-real  " }, deps);
  const created = calls.find((call) => call[0] === "create");
  assert.ok(created);
  assert.deepEqual((created[1] as { initialConfig: unknown }).initialConfig, {
    api: { type: "openai-chat-completions", baseUrl: "http://192.0.2.10:8000/v1" },
    access: { type: "api-key", apiKey: "sk-real" },
  });
});

test("输入无效时不创建任何供应商", async () => {
  for (const [patch, reason] of [
    [{ baseUrl: "" }, "empty-base-url"],
    [{ baseUrl: "not-a-url" }, "invalid-base-url"],
    [{ modelId: "   " }, "empty-model"],
  ] as const) {
    const { deps, calls } = createDeps();
    const result = await connectLoginCustomProvider({ ...baseInput, ...patch }, deps);
    assert.deepEqual(result, { status: "invalid", reason });
    assert.deepEqual(calls, []);
  }
});

test("再次继续会先删掉上一条待定供应商，再创建", async () => {
  const { deps, calls } = createDeps();
  await connectLoginCustomProvider({ ...baseInput, previousProviderId: "provider-old" }, deps);
  assert.deepEqual(
    calls.map((call) => call[0]),
    ["delete", "create", "addModel"],
  );
  assert.deepEqual(calls[0], ["delete", "provider-old"]);
});

test("删除上一条失败时不创建新供应商并保留上一条记录", async () => {
  const { deps, calls } = createDeps({
    deletePersonalProvider: async () => {
      throw new Error("delete failed");
    },
  });
  const result = await connectLoginCustomProvider(
    { ...baseInput, previousProviderId: "provider-old" },
    deps,
  );
  assert.deepEqual(result, {
    status: "failed",
    kind: "other",
    providerId: "provider-old",
    detail: "delete failed",
  });
  assert.deepEqual(calls, []);
});

test("创建失败时不留下待定供应商", async () => {
  const { deps } = createDeps({
    createPersonalProvider: async () => {
      throw new Error("create failed");
    },
  });
  const result = await connectLoginCustomProvider(baseInput, deps);
  assert.deepEqual(result, {
    status: "failed",
    kind: "other",
    providerId: null,
    detail: "create failed",
  });
});

test("添加模型失败时保留已创建的供应商以便下次清理", async () => {
  const { deps } = createDeps({
    addPersonalModel: async () => {
      throw new Error("add model failed");
    },
  });
  const result = await connectLoginCustomProvider(baseInput, deps);
  assert.deepEqual(result, {
    status: "failed",
    kind: "other",
    providerId: "provider-1",
    detail: "add model failed",
  });
});

test("探测被拒绝时归为 Key 错误，探测不可达时归为接口错误", async () => {
  const auth = createDeps({
    testModelConnectivity: async () => ({ success: false, error: { message: "401 Unauthorized" } }),
  });
  const authResult = await connectLoginCustomProvider(baseInput, auth.deps);
  assert.equal(authResult.status, "failed");
  if (authResult.status === "failed") assert.equal(authResult.kind, "auth");

  const endpoint = createDeps({
    testModelConnectivity: async () => ({
      success: false,
      error: { message: "connect ECONNREFUSED 192.0.2.10:8000" },
    }),
  });
  const endpointResult = await connectLoginCustomProvider(baseInput, endpoint.deps);
  assert.equal(endpointResult.status, "failed");
  if (endpointResult.status === "failed") assert.equal(endpointResult.kind, "endpoint");
});

test("获取模型列表会创建不带模型的供应商并返回接口的模型", async () => {
  const { deps, calls } = createDeps();
  const result = await fetchLoginCustomProviderModels(
    {
      providerName: baseInput.providerName,
      baseUrl: baseInput.baseUrl,
      apiKey: "",
      previousProviderId: "provider-old",
    },
    deps,
  );
  assert.deepEqual(result, {
    status: "listed",
    providerId: "provider-1",
    modelIds: ["Qwen3.8-27B", "bge-m3"],
  });
  assert.deepEqual(
    calls.map((call) => call[0]),
    ["delete", "create", "list"],
  );
});

test("获取模型列表失败时保留供应商并带回原因", async () => {
  const { deps } = createDeps({
    listRemoteProviderModels: async () => {
      throw new Error("HTTP 404");
    },
  });
  const result = await fetchLoginCustomProviderModels(
    {
      providerName: baseInput.providerName,
      baseUrl: baseInput.baseUrl,
      apiKey: "",
      previousProviderId: null,
    },
    deps,
  );
  assert.deepEqual(result, { status: "failed", providerId: "provider-1", detail: "HTTP 404" });
});

test("获取模型列表时接口地址无效则不创建供应商", async () => {
  const { deps, calls } = createDeps();
  const result = await fetchLoginCustomProviderModels(
    { providerName: "x", baseUrl: "", apiKey: "", previousProviderId: null },
    deps,
  );
  assert.deepEqual(result, { status: "invalid", reason: "empty-base-url" });
  assert.deepEqual(calls, []);
});
