import assert from "node:assert/strict";
import test from "node:test";
import { resolveRuntimeTCodeEndpointOrigin } from "@tcode/shared";
import {
  lookupPublicModelInfo,
  resetPublicModelCatalogStateForTests,
} from "../src/model-provider/modelInfoCatalogFetch.js";

test.afterEach(() => {
  resetPublicModelCatalogStateForTests();
});

test("HTTP 明确失败后本次进程不再打该源", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response("no", { status: 503 });
  };
  assert.equal(await lookupPublicModelInfo("gpt-test", fetchImpl), undefined);
  assert.equal(await lookupPublicModelInfo("gpt-test", fetchImpl), undefined);
  assert.equal(calls, 3);
});

test("超时或网络错误下次仍可重试", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    throw new Error("network down");
  };
  assert.equal(await lookupPublicModelInfo("gpt-test", fetchImpl), undefined);
  assert.equal(await lookupPublicModelInfo("gpt-test", fetchImpl), undefined);
  assert.equal(calls, 6);
});

test("公开模型目录只从内网 Hub 拉取，不访问任何公网目录站", async () => {
  const requested: string[] = [];
  const fetchImpl = async (input: string | URL | Request) => {
    requested.push(String(input));
    return new Response("no", { status: 404 });
  };
  await lookupPublicModelInfo("gpt-test", fetchImpl as typeof fetch);
  const hubOrigin = resolveRuntimeTCodeEndpointOrigin();
  assert.deepEqual(requested.sort(), [
    `${hubOrigin}/catalog/litellm-prices.json`,
    `${hubOrigin}/catalog/models-dev.json`,
    `${hubOrigin}/catalog/openrouter-models.json`,
  ]);
});

test("Hub 提供的目录文件被解析为模型信息", async () => {
  const fetchImpl = async (input: string | URL | Request) =>
    String(input).endsWith("/catalog/litellm-prices.json")
      ? Response.json({ "hub-model": { max_input_tokens: 32768, max_output_tokens: 4096 } })
      : new Response("no", { status: 404 });
  const info = await lookupPublicModelInfo("hub-model", fetchImpl as typeof fetch);
  assert.equal(info?.contextWindow, 32768);
  assert.equal(info?.maxOutputTokens, 4096);
});
