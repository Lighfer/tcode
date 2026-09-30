import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { createTestHub, listenOnAddress, type TestHub } from "./helpers.js";
import { importRepoModule } from "./repoModules.js";

interface HubProviderPreset {
  name: string;
  apiType: string;
  baseUrl: string;
  modelIds: string[];
  defaultModelId: string;
  apiKey: string | null;
}

type HubProviderPresetsResult =
  | { status: "ready"; presets: HubProviderPreset[] }
  | { status: "empty" }
  | { status: "unavailable"; reason: string; detail: string };

interface HubProviderPresetsModule {
  fetchHubProviderPresets(options: {
    endpointOrigin: string;
    fetchImpl: typeof fetch;
  }): Promise<HubProviderPresetsResult>;
}

describe("客户端契约：真实推荐模型配置读取链路经 Hub 下发", () => {
  let client: HubProviderPresetsModule;
  let testHub: TestHub;
  let origin: string;
  let closeServer: () => Promise<void>;

  before(async () => {
    client = await importRepoModule<HubProviderPresetsModule>(
      "packages/services/src/model-provider/hubProviderPresets.ts",
    );
    testHub = await createTestHub();
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
  });

  afterEach(() => {
    for (const preset of testHub.hub.providerPresets.list()) {
      testHub.hub.providerPresets.remove(preset.id);
    }
  });

  after(async () => {
    await closeServer();
    await testHub.dispose();
  });

  const read = () => client.fetchHubProviderPresets({ endpointOrigin: origin, fetchImpl: fetch });

  it("没有登记时客户端得到空结果，回到手动配置", async () => {
    assert.deepEqual(await read(), { status: "empty" });
  });

  it("登记后客户端按创建顺序读到完整配置，Key 未设置为 null", async () => {
    testHub.hub.providerPresets.create({
      name: "内网 Qwen",
      apiType: "openai-chat-completions",
      baseUrl: "http://192.0.2.10:8000/v1",
      modelIds: ["bge-m3", "Qwen3.8-27B"],
      defaultModelId: "Qwen3.8-27B",
      apiKey: undefined,
    });
    testHub.hub.providerPresets.create({
      name: "Claude 网关",
      apiType: "anthropic-messages",
      baseUrl: "https://gateway.internal.example/anthropic",
      modelIds: ["claude-sonnet"],
      defaultModelId: "claude-sonnet",
      apiKey: "sk-shared-key",
    });

    assert.deepEqual(await read(), {
      status: "ready",
      presets: [
        {
          name: "内网 Qwen",
          apiType: "openai-chat-completions",
          baseUrl: "http://192.0.2.10:8000/v1",
          modelIds: ["bge-m3", "Qwen3.8-27B"],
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

  it("删除后客户端不再读到该配置", async () => {
    const created = testHub.hub.providerPresets.create({
      name: "临时配置",
      apiType: "openai-responses",
      baseUrl: "http://192.0.2.20:8000/v1",
      modelIds: ["gpt-local"],
      defaultModelId: "gpt-local",
      apiKey: undefined,
    });
    assert.equal((await read()).status, "ready");

    testHub.hub.providerPresets.remove(created.id);
    assert.deepEqual(await read(), { status: "empty" });
  });
});
