import assert from "node:assert/strict";
import test from "node:test";
import type { HubProviderPreset, HubProviderPresetsResult } from "@tcode/services";
import { LOGIN_CUSTOM_API_KEY_PLACEHOLDER } from "../src/login/loginCustomProvider.js";
import {
  describeLoginHubPresetsOutcome,
  runLoginHubPresets,
} from "../src/login/loginHubPresets.js";

type LoginHubPresetsDeps = Parameters<typeof runLoginHubPresets>[0];
type Call = readonly [name: string, ...args: unknown[]];

const qwen: HubProviderPreset = {
  name: "内网 Qwen",
  apiType: "openai-chat-completions",
  baseUrl: "http://192.0.2.10:8000/v1",
  modelIds: ["bge-m3", "Qwen3.8-27B"],
  defaultModelId: "Qwen3.8-27B",
  apiKey: null,
};

const claude: HubProviderPreset = {
  name: "Claude 网关",
  apiType: "anthropic-messages",
  baseUrl: "https://gateway.internal.example/anthropic",
  modelIds: ["claude-sonnet"],
  defaultModelId: "claude-sonnet",
  apiKey: "sk-shared-key",
};

function createDeps(overrides: Partial<LoginHubPresetsDeps> = {}) {
  const calls: Call[] = [];
  const rollbackFailures: string[] = [];
  let created = 0;
  const deps: LoginHubPresetsDeps = {
    countProviders: async () => 0,
    fetchPresets: async () => ({ status: "ready", presets: [qwen, claude] }),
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
    readModelId: async (providerId) => {
      calls.push(["readModelId", providerId]);
      return "Qwen3.8-27B";
    },
    ensureConversationWorkspace: async () => ({ path: "/tmp/tcode-conversation" }),
    testModelConnectivity: async (input) => {
      calls.push(["probe", input.providerId, input.modelId]);
      return { success: true };
    },
    reportRollbackFailure: (providerId) => rollbackFailures.push(providerId),
    ...overrides,
  };
  return { deps, calls, rollbackFailures };
}

const callNames = (calls: readonly Call[], name: string) =>
  calls.filter((call) => call[0] === name).map((call) => call.slice(1));

test("本机已有供应商时不请求 Hub，也不创建任何供应商", async () => {
  let fetched = 0;
  const { deps, calls } = createDeps({
    countProviders: async () => 1,
    fetchPresets: async () => {
      fetched += 1;
      return { status: "empty" };
    },
  });
  assert.deepEqual(await runLoginHubPresets(deps), { status: "skipped", reason: "has-provider" });
  assert.equal(fetched, 0);
  assert.deepEqual(calls, []);
});

test("Hub 没有推荐配置时静默跳过，不创建供应商", async () => {
  const { deps, calls } = createDeps({ fetchPresets: async () => ({ status: "empty" }) });
  assert.deepEqual(await runLoginHubPresets(deps), { status: "skipped", reason: "no-presets" });
  assert.deepEqual(calls, []);
});

test("Hub 不可用时原样带回原因，不创建供应商", async () => {
  const unavailable: HubProviderPresetsResult = {
    status: "unavailable",
    reason: "timeout",
    detail: "超时",
  };
  const { deps, calls } = createDeps({ fetchPresets: async () => unavailable });
  assert.deepEqual(await runLoginHubPresets(deps), unavailable);
  assert.deepEqual(calls, []);
});

test("按 Hub 顺序创建全部供应商，默认模型先添加，只探测第一项", async () => {
  const { deps, calls } = createDeps();
  const result = await runLoginHubPresets(deps);

  assert.deepEqual(result, { status: "saved", providerId: "provider-1", modelId: "Qwen3.8-27B" });
  assert.deepEqual(calls, [
    [
      "create",
      {
        providerName: "内网 Qwen",
        initialConfig: {
          api: { type: "openai-chat-completions", baseUrl: "http://192.0.2.10:8000/v1" },
          access: { type: "api-key", apiKey: LOGIN_CUSTOM_API_KEY_PLACEHOLDER },
        },
      },
    ],
    ["addModel", "provider-1", "Qwen3.8-27B", {}, true],
    ["addModel", "provider-1", "bge-m3", {}, true],
    [
      "create",
      {
        providerName: "Claude 网关",
        initialConfig: {
          api: {
            type: "anthropic-messages",
            baseUrl: "https://gateway.internal.example/anthropic",
          },
          access: { type: "api-key", apiKey: "sk-shared-key" },
        },
      },
    ],
    ["addModel", "provider-2", "claude-sonnet", {}, true],
    ["readModelId", "provider-1"],
    ["probe", "provider-1", "Qwen3.8-27B"],
  ]);
});

test("探测失败时删除本轮创建的全部供应商，并按 Key 分类返回", async () => {
  const { deps, calls } = createDeps({
    testModelConnectivity: async () => ({
      success: false,
      error: { message: "401 Unauthorized" },
    }),
  });
  const result = await runLoginHubPresets(deps);

  assert.deepEqual(result, {
    status: "failed",
    kind: "auth",
    providerId: null,
    detail: "401 Unauthorized",
  });
  assert.deepEqual(callNames(calls, "delete").flat().sort(), ["provider-1", "provider-2"]);
});

test("供应商没有模型时按模型失败处理并回滚", async () => {
  const { deps, calls } = createDeps({ readModelId: async () => null });
  const result = await runLoginHubPresets(deps);

  assert.deepEqual(result, { status: "failed", kind: "model", providerId: null, detail: "" });
  assert.deepEqual(callNames(calls, "delete").flat().sort(), ["provider-1", "provider-2"]);
});

test("读取首个模型抛出异常时同样回滚，不留下供应商", async () => {
  const { deps, calls } = createDeps({
    readModelId: async () => {
      throw new Error("registry 未就绪");
    },
  });
  const result = await runLoginHubPresets(deps);

  assert.deepEqual(result, {
    status: "failed",
    kind: "other",
    providerId: null,
    detail: "registry 未就绪",
  });
  assert.deepEqual(callNames(calls, "delete").flat().sort(), ["provider-1", "provider-2"]);
});

test("创建第二个供应商失败时回滚已创建的第一个，且不进入探测", async () => {
  let created = 0;
  const { deps, calls } = createDeps({
    createPersonalProvider: async () => {
      created += 1;
      if (created === 2) throw new Error("名称重复");
      return { providerId: `provider-${created}` };
    },
  });
  const result = await runLoginHubPresets(deps);

  assert.deepEqual(result, { status: "provision-failed", detail: "名称重复" });
  assert.deepEqual(callNames(calls, "delete"), [["provider-1"]]);
  assert.deepEqual(callNames(calls, "probe"), []);
});

test("添加模型失败时回滚包含刚创建的那个供应商", async () => {
  const { deps, calls } = createDeps({
    addPersonalModel: async () => {
      throw new Error("配置写入失败");
    },
  });
  const result = await runLoginHubPresets(deps);

  assert.deepEqual(result, { status: "provision-failed", detail: "配置写入失败" });
  assert.deepEqual(callNames(calls, "delete"), [["provider-1"]]);
});

test("回滚时某个供应商删除失败，其余仍会删除，并如实上报", async () => {
  const deleted: string[] = [];
  const { deps, rollbackFailures } = createDeps({
    testModelConnectivity: async () => ({ success: false, error: { message: "ECONNREFUSED" } }),
    deletePersonalProvider: async (providerId) => {
      if (providerId === "provider-1") throw new Error("磁盘只读");
      deleted.push(providerId);
    },
  });
  const result = await runLoginHubPresets(deps);

  assert.equal(result.status, "failed");
  assert.deepEqual(deleted, ["provider-2"]);
  assert.deepEqual(rollbackFailures, ["provider-1"]);
});

test("失败结果映射为界面文案：不可用原因、创建失败、探测分类", () => {
  assert.equal(
    describeLoginHubPresetsOutcome({ status: "saved", providerId: "p", modelId: "m" }),
    null,
  );
  assert.equal(describeLoginHubPresetsOutcome({ status: "skipped", reason: "no-presets" }), null);
  assert.equal(describeLoginHubPresetsOutcome({ status: "skipped", reason: "has-provider" }), null);

  assert.deepEqual(
    describeLoginHubPresetsOutcome({ status: "unavailable", reason: "timeout", detail: "" }),
    { id: "login.hubPresets.reason.timeout" },
  );
  assert.deepEqual(
    describeLoginHubPresetsOutcome({ status: "unavailable", reason: "network", detail: "x" }),
    { id: "login.hubPresets.reason.network" },
  );
  assert.deepEqual(
    describeLoginHubPresetsOutcome({
      status: "unavailable",
      reason: "http-error",
      detail: "HTTP 500",
    }),
    { id: "login.hubPresets.reason.httpError", values: { detail: "HTTP 500" } },
  );
  assert.deepEqual(
    describeLoginHubPresetsOutcome({
      status: "unavailable",
      reason: "invalid-response",
      detail: "x",
    }),
    { id: "login.hubPresets.reason.invalidResponse" },
  );
  assert.deepEqual(
    describeLoginHubPresetsOutcome({ status: "provision-failed", detail: "名称重复" }),
    {
      id: "login.hubPresets.reason.provision",
      values: { detail: "名称重复" },
    },
  );

  for (const [kind, id] of [
    ["auth", "login.hubPresets.reason.auth"],
    ["endpoint", "login.hubPresets.reason.endpoint"],
    ["model", "login.hubPresets.reason.model"],
  ] as const) {
    assert.deepEqual(
      describeLoginHubPresetsOutcome({ status: "failed", kind, providerId: null, detail: "x" }),
      { id },
    );
  }
  assert.deepEqual(
    describeLoginHubPresetsOutcome({
      status: "failed",
      kind: "other",
      providerId: null,
      detail: "boom",
    }),
    { id: "login.hubPresets.reason.other", values: { reason: "boom" } },
  );
  assert.deepEqual(
    describeLoginHubPresetsOutcome({
      status: "failed",
      kind: "other",
      providerId: null,
      detail: "",
    }),
    { id: "login.hubPresets.reason.unknown" },
  );
});
