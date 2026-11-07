import assert from "node:assert/strict";
import test from "node:test";
import { getModelImageInputUnsupportedIssue } from "@tcode/shared/model-image-limit";
import {
  resolveImageInputUnsupportedNotice,
  resolveModelInputFormat,
  type ImageInputSelectionView,
} from "../src/lib/composerImageInputNotice.js";

/** 选型视图的最小替身：每个模型只带本规则读取的图片能力字段。 */
function selectionViewFixture(
  models: ReadonlyArray<{
    providerId: string;
    modelId: string;
    inputFormat?: { supportsImage?: boolean | null } | null;
  }>,
): ImageInputSelectionView {
  const providerIds = [...new Set(models.map((model) => model.providerId))];
  return {
    providers: providerIds.map((providerId) => ({
      providerId,
      models: models
        .filter((model) => model.providerId === providerId)
        .map((model) => ({
          modelId: model.modelId,
          config: {
            properties: model.inputFormat === undefined ? {} : { inputFormat: model.inputFormat },
          },
        })),
    })),
  };
}

test("supportsImage 明确为 false 且有图片时给出提示，数量原样带回", () => {
  assert.deepEqual(getModelImageInputUnsupportedIssue({ supportsImage: false }, 2), {
    code: "IMAGE_INPUT_UNSUPPORTED",
    imageCount: 2,
  });
});

test("支持图片、没有图片、能力未声明或格式未知时都不提示", () => {
  assert.equal(getModelImageInputUnsupportedIssue({ supportsImage: true }, 3), null);
  assert.equal(getModelImageInputUnsupportedIssue({ supportsImage: false }, 0), null);
  // 能力字段未声明时有效值可能来自更低一层配置，无法断定不支持，不能误报。
  assert.equal(getModelImageInputUnsupportedIssue({}, 2), null);
  assert.equal(getModelImageInputUnsupportedIssue({ supportsImage: null }, 2), null);
  assert.equal(getModelImageInputUnsupportedIssue(undefined, 2), null);
  assert.equal(getModelImageInputUnsupportedIssue(null, 2), null);
});

test("按选型从视图里取出该模型的输入格式", () => {
  const view = selectionViewFixture([
    { providerId: "hub", modelId: "text-only", inputFormat: { supportsImage: false } },
    { providerId: "hub", modelId: "vision", inputFormat: { supportsImage: true } },
  ]);

  assert.deepEqual(resolveModelInputFormat(view, { providerId: "hub", modelId: "text-only" }), {
    supportsImage: false,
  });
  assert.equal(resolveModelInputFormat(view, { providerId: "hub", modelId: "missing" }), undefined);
  assert.equal(
    resolveModelInputFormat(view, { providerId: "other", modelId: "vision" }),
    undefined,
  );
  assert.equal(resolveModelInputFormat(view, null), undefined);
  assert.equal(resolveModelInputFormat(null, { providerId: "hub", modelId: "vision" }), undefined);
});

test("输入区只在当前模型明确不支持图片且草稿含图片时提示", () => {
  const view = selectionViewFixture([
    { providerId: "hub", modelId: "text-only", inputFormat: { supportsImage: false } },
    { providerId: "hub", modelId: "vision", inputFormat: { supportsImage: true } },
    { providerId: "hub", modelId: "undeclared" },
  ]);
  const textOnly = { providerId: "hub", modelId: "text-only" };

  assert.deepEqual(
    resolveImageInputUnsupportedNotice({ view, selection: textOnly, imageCount: 2 }),
    {
      imageCount: 2,
    },
  );
  // 换成支持图片的模型后提示消失。
  assert.equal(
    resolveImageInputUnsupportedNotice({
      view,
      selection: { providerId: "hub", modelId: "vision" },
      imageCount: 2,
    }),
    null,
  );
  // 移除图片后提示消失。
  assert.equal(
    resolveImageInputUnsupportedNotice({ view, selection: textOnly, imageCount: 0 }),
    null,
  );
  // 能力字段未声明、选型缺失、视图缺失都无法判断，不提示。
  assert.equal(
    resolveImageInputUnsupportedNotice({
      view,
      selection: { providerId: "hub", modelId: "undeclared" },
      imageCount: 2,
    }),
    null,
  );
  assert.equal(resolveImageInputUnsupportedNotice({ view, selection: null, imageCount: 2 }), null);
  assert.equal(
    resolveImageInputUnsupportedNotice({ view: null, selection: textOnly, imageCount: 2 }),
    null,
  );
});
