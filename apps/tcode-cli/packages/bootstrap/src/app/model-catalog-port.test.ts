import assert from "node:assert/strict";
import test from "node:test";
import { createModelCatalogPort } from "./model-catalog-port.js";

function provider(
  providerId: string,
  visibility: "visible" | "hidden",
  modelIds: readonly string[],
) {
  return {
    providerId,
    providerName: providerId,
    templateId: "template",
    config: { visibility },
    models: modelIds.map((modelId) => ({
      modelId,
      config: {
        optionSpecs: { reasoningLevel: { values: ["low", "high"] } },
        properties: { contextWindow: 128_000 },
      },
    })),
  };
}

test("模型目录过滤隐藏 Provider，不向子代理默认规则暴露其模型", () => {
  const view = {
    revision: 1,
    providers: [
      provider("visible-provider", "visible", ["GLM-5.4", "GLM-5.3-Flash"]),
      provider("hidden-provider", "hidden", ["GLM-5.4", "GLM-5.3-Flash"]),
    ],
  };
  const port = createModelCatalogPort({
    registry: { getView: () => view } as never,
    currentSelection: () => ({ providerId: "visible-provider", modelId: "GLM-5.4" }),
  });

  const models = port.listModels();
  assert.deepEqual(
    models.map((entry) => `${entry.providerId}/${entry.modelId}`),
    ["visible-provider/GLM-5.4", "visible-provider/GLM-5.3-Flash"],
  );
  assert.equal(models[0]?.current, true);
  assert.equal(models[1]?.current, false);
});
