import assert from "node:assert/strict";
import test from "node:test";
import { resolveRuntimeTCodeEndpointOrigin } from "@tcode/shared";
import { fetchHubProviderPresets } from "../src/model-provider/hubProviderPresets.js";

const ORIGIN = "http://hub.test:51234";
const PRESETS_URL = `${ORIGIN}/api/v1/client/provider-presets`;

const validPreset = {
  id: "8b1f6d0e-0000-4000-8000-000000000001",
  name: "内网 Qwen",
  apiType: "openai-chat-completions",
  baseUrl: "http://192.0.2.10:8000/v1",
  modelIds: ["Qwen3.8-27B", "bge-m3"],
  defaultModelId: "Qwen3.8-27B",
  apiKey: null,
};

const envelope = (presets: unknown) =>
  Response.json({ code: 0, success: true, msg: "ok", data: { presets } });

const fetchReturning =
  (response: () => Response): typeof fetch =>
  async () =>
    response();

test("请求只带 Accept，不带请求体与凭据，不跟随重定向", async () => {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), init });
    return envelope([]);
  };
  await fetchHubProviderPresets({ endpointOrigin: ORIGIN, fetchImpl });

  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request?.url, PRESETS_URL);
  assert.equal(request?.init?.method, "GET");
  assert.equal(request?.init?.body, undefined);
  assert.equal(request?.init?.redirect, "error");
  assert.deepEqual(request?.init?.headers, { Accept: "application/json" });
  assert.ok(request?.init?.signal);
});

test("未指定端点时使用运行期解析出的 Hub 端点", async () => {
  const requested: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    requested.push(String(input));
    return envelope([]);
  };
  await fetchHubProviderPresets({ fetchImpl });
  assert.deepEqual(requested, [
    `${resolveRuntimeTCodeEndpointOrigin()}/api/v1/client/provider-presets`,
  ]);
});

test("合法响应按 Hub 顺序返回客户端需要的字段", async () => {
  const second = {
    ...validPreset,
    id: "8b1f6d0e-0000-4000-8000-000000000002",
    name: "Claude 网关",
    apiType: "anthropic-messages",
    baseUrl: "https://gateway.internal.example/anthropic",
    modelIds: ["claude-sonnet"],
    defaultModelId: "claude-sonnet",
    apiKey: "sk-shared-key",
  };
  const result = await fetchHubProviderPresets({
    endpointOrigin: ORIGIN,
    fetchImpl: fetchReturning(() => envelope([validPreset, second])),
  });

  assert.deepEqual(result, {
    status: "ready",
    presets: [
      {
        name: "内网 Qwen",
        apiType: "openai-chat-completions",
        baseUrl: "http://192.0.2.10:8000/v1",
        modelIds: ["Qwen3.8-27B", "bge-m3"],
        defaultModelId: "Qwen3.8-27B",
        apiKey: null,
      },
      {
        name: "Claude 网关",
        apiType: "anthropic-messages",
        baseUrl: "https://gateway.internal.example/anthropic",
        modelIds: ["claude-sonnet"],
        defaultModelId: "claude-sonnet",
        apiKey: "sk-shared-key",
      },
    ],
  });
});

test("空列表与旧版 Hub 的 404 都视为没有推荐配置", async () => {
  const empty = await fetchHubProviderPresets({
    endpointOrigin: ORIGIN,
    fetchImpl: fetchReturning(() => envelope([])),
  });
  assert.deepEqual(empty, { status: "empty" });

  const notFound = await fetchHubProviderPresets({
    endpointOrigin: ORIGIN,
    fetchImpl: fetchReturning(() => new Response("not found", { status: 404 })),
  });
  assert.deepEqual(notFound, { status: "empty" });
});

test("其他 HTTP 错误判为不可用并带上状态码", async () => {
  const result = await fetchHubProviderPresets({
    endpointOrigin: ORIGIN,
    fetchImpl: fetchReturning(() => new Response("boom", { status: 500 })),
  });
  assert.deepEqual(result, { status: "unavailable", reason: "http-error", detail: "HTTP 500" });
});

test("连接失败判为网络不可用", async () => {
  const result = await fetchHubProviderPresets({
    endpointOrigin: ORIGIN,
    fetchImpl: async () => {
      throw new TypeError("fetch failed");
    },
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.status === "unavailable" && result.reason, "network");
});

test("等不到响应头时按超时处理", async () => {
  const fetchImpl: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      );
    });
  const result = await fetchHubProviderPresets({
    endpointOrigin: ORIGIN,
    fetchImpl,
    timeoutMs: 20,
  });
  assert.equal(result.status === "unavailable" && result.reason, "timeout");
});

test("响应体读到一半停住时同样按超时处理", async () => {
  const fetchImpl: typeof fetch = async (_input, init) => {
    const signal = init?.signal;
    const body = new ReadableStream({
      start(controller) {
        signal?.addEventListener("abort", () =>
          controller.error(new DOMException("aborted", "AbortError")),
        );
      },
    });
    return new Response(body, { status: 200 });
  };
  const result = await fetchHubProviderPresets({
    endpointOrigin: ORIGIN,
    fetchImpl,
    timeoutMs: 20,
  });
  assert.equal(result.status === "unavailable" && result.reason, "timeout");
});

test("响应不是合法的信封时判为响应不合法", async () => {
  const bodies: (() => Response)[] = [
    () => new Response("<html>gateway</html>", { status: 200 }),
    () => Response.json({ code: 500, success: false, msg: "失败" }),
    () => Response.json({ code: 0, success: true, msg: "ok", data: {} }),
    () => Response.json({ code: 0, success: true, msg: "ok", data: { presets: "none" } }),
    () => Response.json(["presets"]),
  ];
  for (const body of bodies) {
    const result = await fetchHubProviderPresets({
      endpointOrigin: ORIGIN,
      fetchImpl: fetchReturning(body),
    });
    assert.equal(result.status === "unavailable" && result.reason, "invalid-response");
  }
});

const invalidPresets: readonly (readonly [label: string, patch: Record<string, unknown>])[] = [
  ["名称为空", { name: "   " }],
  ["名称超过 64 个字符", { name: "n".repeat(65) }],
  ["协议未知", { apiType: "gemini" }],
  ["接口地址不是 URL", { baseUrl: "192.0.2.10:8000/v1" }],
  ["接口地址不是 http(s)", { baseUrl: "ftp://hub.internal.example/v1" }],
  ["接口地址带用户名密码", { baseUrl: "http://user:pass@hub.internal.example/v1" }],
  ["模型列表为空", { modelIds: [], defaultModelId: "Qwen3.8-27B" }],
  ["模型 ID 重复", { modelIds: ["a", "a"], defaultModelId: "a" }],
  ["模型 ID 为空串", { modelIds: ["a", ""], defaultModelId: "a" }],
  ["模型 ID 不是字符串", { modelIds: ["a", 1], defaultModelId: "a" }],
  ["默认模型不在列表中", { defaultModelId: "other-model" }],
  ["Key 为空串", { apiKey: "" }],
  ["Key 含空白", { apiKey: "sk-with space" }],
  ["Key 不是字符串", { apiKey: 123 }],
];

for (const [label, patch] of invalidPresets) {
  test(`任意一项不合法则整个响应作废：${label}`, async () => {
    const result = await fetchHubProviderPresets({
      endpointOrigin: ORIGIN,
      fetchImpl: fetchReturning(() => envelope([validPreset, { ...validPreset, ...patch }])),
    });
    assert.equal(result.status === "unavailable" && result.reason, "invalid-response");
  });
}

test("不合法的说明不包含响应里的取值，避免 Key 进入日志", async () => {
  const secret = "sk-secret-value with space";
  const result = await fetchHubProviderPresets({
    endpointOrigin: ORIGIN,
    fetchImpl: fetchReturning(() => envelope([{ ...validPreset, apiKey: secret }])),
  });
  assert.equal(result.status, "unavailable");
  assert.equal(JSON.stringify(result).includes("sk-secret-value"), false);
});
