import assert from "node:assert/strict";
import test from "node:test";
import type { ModelCatalogEntry, ModelSelection } from "@tcode/contracts";
import type { EffectiveModelSelectionResult } from "@tcode/shared/model-selection";
import {
  resolveSubagentDefaultFlashSelection,
  resolveSubagentSelection,
  SUBAGENT_DEFAULT_FLASH_MODEL_ID,
} from "./subagent-selection.js";

const PROVIDER_ID = "personal:team-gateway";

function catalogEntry(
  modelId: string,
  overrides: Partial<ModelCatalogEntry> = {},
): ModelCatalogEntry {
  return {
    providerId: PROVIDER_ID,
    modelId,
    reasoningLevels: ["low", "high", "max"],
    defaultReasoningLevel: "max",
    current: false,
    ...overrides,
  };
}

function defaultCatalog(): ModelCatalogEntry[] {
  return [catalogEntry("GLM-5.4"), catalogEntry("GLM-5.3-Flash"), catalogEntry("GLM-5.1")];
}

const parentSelection: ModelSelection = {
  providerId: PROVIDER_ID,
  modelId: "GLM-5.4",
  options: { reasoningLevel: "high" },
};

function completeMissingReasoningLevel(
  selection: ModelSelection,
  options?: { completeMissingReasoningLevel?: boolean },
): EffectiveModelSelectionResult {
  if (selection.options?.reasoningLevel) return { effectiveSelection: selection };
  if (!options?.completeMissingReasoningLevel) {
    return { effectiveSelection: selection, selectionIssue: "reasoning-level-missing" };
  }
  return {
    effectiveSelection: {
      ...selection,
      options: { reasoningLevel: "max" },
    },
  };
}

test("GLM-5.4 默认子代理在本地目录存在同 Provider Flash 时采用组合", () => {
  const calls: Array<{
    selection: ModelSelection;
    options?: { completeMissingReasoningLevel?: boolean };
  }> = [];
  const result = resolveSubagentSelection({
    catalogEntries: defaultCatalog(),
    parentSelection,
    applyDefaultModelRule: true,
    resolveSelection: (selection, options) => {
      calls.push({ selection, options });
      return completeMissingReasoningLevel(selection, options);
    },
  });

  assert.deepEqual(result, {
    hasConcreteModel: true,
    selection: {
      providerId: PROVIDER_ID,
      modelId: SUBAGENT_DEFAULT_FLASH_MODEL_ID,
      options: { reasoningLevel: "max" },
    },
  });
  assert.deepEqual(calls, [
    {
      selection: { providerId: PROVIDER_ID, modelId: SUBAGENT_DEFAULT_FLASH_MODEL_ID },
      options: { completeMissingReasoningLevel: true },
    },
  ]);
});

test("父模型和目录模型 ID 大小写不敏感，并返回目录中的规范拼写", () => {
  const result = resolveSubagentDefaultFlashSelection(
    { providerId: PROVIDER_ID, modelId: "glm-5.4" },
    [catalogEntry("glm-5.3-flash")],
  );
  assert.deepEqual(result, { providerId: PROVIDER_ID, modelId: "glm-5.3-flash" });
});

test("显式 profile 模型覆盖默认 Flash 规则", () => {
  const explicit: ModelSelection = {
    providerId: PROVIDER_ID,
    modelId: "GLM-5.1",
    options: { reasoningLevel: "high" },
  };
  const calls: ModelSelection[] = [];
  const result = resolveSubagentSelection({
    catalogEntries: defaultCatalog(),
    profileSelection: explicit,
    parentSelection,
    applyDefaultModelRule: true,
    resolveSelection: (selection) => {
      calls.push(selection);
      return { effectiveSelection: selection };
    },
  });

  assert.deepEqual(result, { hasConcreteModel: true, selection: explicit });
  assert.deepEqual(calls, [explicit]);
});

test("内部显式 override 保持原选择且不调用解析器", () => {
  const override: ModelSelection = {
    providerId: PROVIDER_ID,
    modelId: "GLM-5.1",
    options: { reasoningLevel: "low" },
  };
  let resolverCalls = 0;
  const result = resolveSubagentSelection({
    catalogEntries: defaultCatalog(),
    overrideSelection: override,
    parentSelection,
    applyDefaultModelRule: true,
    resolveSelection: () => {
      resolverCalls += 1;
      return { effectiveSelection: null };
    },
  });

  assert.deepEqual(result, { hasConcreteModel: false, selection: override });
  assert.equal(resolverCalls, 0);
});

test("非 GLM-5.4 主模型不组合 Flash，保持继承父模型", () => {
  for (const modelId of ["GLM-5.3", "glm-5.3", "GLM-4.7", "other-model"]) {
    assert.equal(
      resolveSubagentDefaultFlashSelection({ providerId: PROVIDER_ID, modelId }, defaultCatalog()),
      undefined,
    );
    let resolverCalls = 0;
    const result = resolveSubagentSelection({
      catalogEntries: defaultCatalog(),
      parentSelection: { ...parentSelection, modelId },
      applyDefaultModelRule: true,
      resolveSelection: () => {
        resolverCalls += 1;
        return { effectiveSelection: null };
      },
    });
    assert.deepEqual(result, {
      hasConcreteModel: false,
      selection: { ...parentSelection, modelId },
    });
    assert.equal(resolverCalls, 0);
  }
});

test("目录缺失、无 Flash、不同 Provider 或 Flash 被禁用时不解析并退回继承", () => {
  const missingCases: Array<readonly ModelCatalogEntry[] | undefined> = [
    undefined,
    [],
    [catalogEntry("GLM-5.4")],
    [catalogEntry("GLM-5.3-Flash", { providerId: "other-provider" })],
    [catalogEntry("GLM-5.3-Flash", { disabledReason: "disabled by policy" })],
  ];
  for (const catalogEntries of missingCases) {
    let resolverCalls = 0;
    const result = resolveSubagentSelection({
      ...(catalogEntries ? { catalogEntries } : {}),
      parentSelection,
      applyDefaultModelRule: true,
      resolveSelection: () => {
        resolverCalls += 1;
        return { effectiveSelection: null };
      },
    });
    assert.deepEqual(result, { hasConcreteModel: false, selection: parentSelection });
    assert.equal(resolverCalls, 0);
  }
});

test("Flash 解析失败时退回父模型而不是让子任务失败", () => {
  const result = resolveSubagentSelection({
    catalogEntries: defaultCatalog(),
    parentSelection,
    applyDefaultModelRule: true,
    resolveSelection: () => ({ effectiveSelection: null, selectionIssue: "model-not-found" }),
  });
  assert.deepEqual(result, { hasConcreteModel: false, selection: parentSelection });
});
