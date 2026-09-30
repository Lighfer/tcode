import assert from "node:assert/strict";
import test from "node:test";
import {
  manualModelConfigSchema,
  type ModelConfigObject,
  type ProviderSettingsFacade,
  type SavePersonalModelDraftInput,
} from "@tcode/provider";
import {
  rememberProviderModelInfo,
  resetPublicModelCatalogStateForTests,
} from "../src/model-provider/modelInfoCatalogFetch.js";
import { createProviderSettingsService } from "../src/model-provider/providerFacadeServices.js";

const PROVIDER_ID = "personal:catalog-test";
const MODEL_ID = "catalog-model";
const originalFetch = globalThis.fetch;

const MANUAL_CONFIG: ModelConfigObject = {
  properties: {
    contextWindow: 131072,
    supportsJsonSchemaOutput: false,
    supportsNativeWebSearch: false,
    supportsMidConversationSystem: false,
    inputFormat: { supportsImage: true, supportsVideo: false, supportsPdf: false },
  },
  optionSpecs: {
    reasoningLevel: { values: ["low", "medium"], map: "{'reasoning_effort': reasoningLevel}" },
    maxOutputTokens: { max: 32768 },
  },
};

test.beforeEach(() => {
  globalThis.fetch = async () => new Response("no", { status: 503 });
  rememberProviderModelInfo(PROVIDER_ID, {
    [MODEL_ID]: {
      contextWindow: 262144,
      maxOutputTokens: 262144,
      supportsImage: true,
      supportsAudio: true,
      supportsToolCall: true,
    },
  });
});

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  resetPublicModelCatalogStateForTests();
});

async function saveDraft(
  personalConfig: ModelConfigObject,
  useRecommendedConfig?: boolean,
): Promise<ModelConfigObject> {
  let saved: SavePersonalModelDraftInput | undefined;
  const facade = {
    resolveSpecificBuiltinModelConfig: () => ({}),
    savePersonalModelDraft: async (input: SavePersonalModelDraftInput) => {
      saved = input;
      return {};
    },
  } as unknown as ProviderSettingsFacade;

  await createProviderSettingsService(facade).savePersonalModelDraft({
    providerId: PROVIDER_ID,
    originalModelId: MODEL_ID,
    nextModelId: MODEL_ID,
    personalConfig,
    basedOnRevision: 1,
    ...(useRecommendedConfig === undefined ? {} : { useRecommendedConfig }),
  });
  assert.ok(saved);
  return saved.personalConfig;
}

test("手动模式保存不叠加目录补丁，系统叶子不会进入手动规则", async () => {
  const personalConfig = await saveDraft(MANUAL_CONFIG, false);

  assert.deepEqual(personalConfig, MANUAL_CONFIG);
  assert.doesNotThrow(() => manualModelConfigSchema.parse(personalConfig));
});

test("智能模式保存把目录补丁垫在个人值下面，系统叶子随规则落盘", async () => {
  const personalConfig = await saveDraft({ properties: { contextWindow: 131072 } }, true);

  assert.equal(personalConfig.properties?.contextWindow, 131072);
  assert.equal(personalConfig.properties?.supportsToolCall, true);
  assert.equal(personalConfig.properties?.inputFormat?.supportsAudio, true);
  assert.equal(personalConfig.optionSpecs?.maxOutputTokens?.max, 262144);
});

test("尚无个人规则的新模型按智能模式叠加目录补丁", async () => {
  const personalConfig = await saveDraft({}, undefined);

  assert.equal(personalConfig.properties?.supportsToolCall, true);
});
