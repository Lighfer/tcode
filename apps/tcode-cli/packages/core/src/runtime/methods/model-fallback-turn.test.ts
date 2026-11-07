import assert from "node:assert/strict";
import test from "node:test";
import type { Model, ModelCatalogEntry, ModelSelection } from "@tcode/contracts";
import { TurnMachineImpl } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { continueTurnAfterModelFallback } from "./model-fallback-turn.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";

const PRIMARY_LEVEL = "medium";

test("备用模型启用时补齐主模型不支持的档位，并把实际档位写入会话选型和事件", async () => {
  const harness = createHarness({
    chain: [{ providerId: "p", modelId: "backup" }],
    catalog: [catalogEntry("p", "backup", ["low", "high"])],
  });

  const switched = await harness.run();

  assert.equal(switched, true);
  assert.deepEqual(harness.factoryCalls, [
    { providerId: "p", modelId: "backup", options: { reasoningLevel: "high" } },
  ]);
  assert.equal(harness.state.model.modelId, "backup");
  assert.equal(harness.state.model.options.reasoningLevel, "high");
  assert.deepEqual(harness.sessionSelections, harness.factoryCalls);
  assert.equal(harness.selectedEvents.length, 1);
  assert.equal(harness.selectedEvents[0]?.origin, "turnFallback");
  assert.equal(harness.selectedEvents[0]?.effectiveReasoningLevel, "high");
});

test("备用模型支持主模型当前档位时沿用该档位", async () => {
  const harness = createHarness({
    chain: [{ providerId: "p", modelId: "backup" }],
    catalog: [catalogEntry("p", "backup", ["low", "medium", "high"])],
  });

  assert.equal(await harness.run(), true);
  assert.equal(harness.state.model.options.reasoningLevel, PRIMARY_LEVEL);
});

test("宿主没有模型目录端口时，备用模型沿用主模型当前档位创建", async () => {
  const harness = createHarness({
    chain: [{ providerId: "p", modelId: "backup" }],
    catalog: undefined,
  });

  assert.equal(await harness.run(), true);
  assert.deepEqual(harness.factoryCalls, [
    { providerId: "p", modelId: "backup", options: { reasoningLevel: PRIMARY_LEVEL } },
  ]);
});

test("链里前面的备用模型无法启用时跳过它，改用后面的备用模型", async () => {
  const harness = createHarness({
    chain: [
      { providerId: "p", modelId: "ghost" },
      { providerId: "p", modelId: "backup" },
    ],
    catalog: [catalogEntry("p", "backup", ["low", "high"])],
  });

  assert.equal(await harness.run(), true);
  assert.deepEqual(
    harness.factoryCalls.map((selection) => selection.modelId),
    ["backup"],
  );
  assert.equal(harness.state.model.modelId, "backup");
  const skipped = harness.warnings.filter(
    (entry) => entry.event === "model.fallback.create_failed",
  );
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0]?.modelId, "ghost");
  // 后面的备用模型启用成功，不再给错误消息追加提示。
  assert.equal(harness.error.message, "Cannot connect to API");
});

test("所有备用模型都无法启用时保持原错误和原选型，并把原因写进错误消息", async () => {
  const harness = createHarness({
    chain: [
      { providerId: "p", modelId: "ghost" },
      { providerId: "p", modelId: "backup" },
    ],
    catalog: [catalogEntry("p", "backup", ["low", "high"])],
    createFailure: new Error("provider rejected the request"),
  });

  assert.equal(await harness.run(), false);
  assert.equal(harness.state.model.modelId, "primary");
  assert.equal(harness.sessionSelections.length, 0);
  assert.equal(harness.selectedEvents.length, 0);
  assert.equal(
    harness.error.message,
    [
      "Cannot connect to API",
      "备用模型未能启用：p/ghost（不在当前可选的模型列表中，可能已被删除或停用）；" +
        "p/backup（provider rejected the request）",
    ].join("\n"),
  );
});

test("没有配置备用模型时不改错误消息", async () => {
  const harness = createHarness({ chain: [], catalog: [] });

  assert.equal(await harness.run(), false);
  assert.equal(harness.error.message, "Cannot connect to API");
});

interface HarnessOptions {
  chain: { providerId: string; modelId: string }[];
  catalog: ModelCatalogEntry[] | undefined;
  /** 设置后模型工厂对任何选型都抛出该错误。 */
  createFailure?: Error;
}

function createHarness(options: HarnessOptions) {
  const factoryCalls: ModelSelection[] = [];
  const sessionSelections: ModelSelection[] = [];
  const selectedEvents: Array<Record<string, unknown>> = [];
  const warnings: Array<Record<string, unknown>> = [];

  const runtime = {
    config: { modelFallbackChain: options.chain },
    sessionId: "session-1",
    logger: {
      info: () => undefined,
      warn: (_message: string, context: Record<string, unknown>) => {
        warnings.push(context);
      },
    },
    modelCatalogPort: options.catalog ? { listModels: () => options.catalog } : undefined,
    modelFactory: ({ selection }: { selection: ModelSelection }) => {
      factoryCalls.push(selection);
      if (options.createFailure) throw options.createFailure;
      // 与真实 Provider Registry 的校验一致：选型缺思考档位直接拒绝创建。
      if (selection.options?.reasoningLevel === undefined) {
        throw new Error(
          `Reasoning level is required for ${selection.providerId}/${selection.modelId}`,
        );
      }
      return fakeModel(selection);
    },
    persistAssistantMessage: async () => undefined,
    getSessionModelSelection: () => primarySelection(),
    setSessionModelSelection: (selection: ModelSelection) => {
      sessionSelections.push(selection);
    },
    emitModelSelected: async (payload: Record<string, unknown>) => {
      selectedEvents.push(payload);
    },
  } as unknown as AgentRuntimeInternal;

  const machine = new TurnMachineImpl(
    TurnMachineImpl.create("session-1" as never, 1, "hi").start(),
  );
  const state = {
    turnAbortSignal: new AbortController().signal,
    model: fakeModel(primarySelection()),
    modelFallbackTried: undefined,
    modelSelectionScope: "session",
    userMessageId: "user-1",
    modelResponse: "",
    modelStepCount: 0,
    historyRoundCount: 0,
    turnMachine: new TurnMachineImpl(machine.startModelRequest("p/primary", [])),
  } as unknown as RegularTurnLoopState;

  const error = Object.assign(new Error("Cannot connect to API"), {
    context: { reason: "server_error" },
  });

  return {
    state,
    error,
    factoryCalls,
    sessionSelections,
    selectedEvents,
    warnings,
    run: () =>
      continueTurnAfterModelFallback(runtime, {
        abandonStreaming: async () => undefined,
        assistantCreatedAt: Date.now(),
        assistantMessageId: "assistant-1" as never,
        error,
        modelTraceContext: {} as never,
        state,
      }),
  };
}

function primarySelection(): ModelSelection {
  return { providerId: "p", modelId: "primary", options: { reasoningLevel: PRIMARY_LEVEL } };
}

function fakeModel(selection: ModelSelection): Model {
  const reasoningLevel = selection.options?.reasoningLevel;
  return {
    providerId: selection.providerId,
    modelId: selection.modelId,
    displayName: selection.modelId,
    properties: {},
    requestCapabilities: {},
    optionSpecs: { reasoningLevel: { values: ["low", "medium", "high"] } },
    options: reasoningLevel ? { reasoningLevel } : {},
    bind() {
      return this;
    },
    generateText: async () => {
      throw new Error("测试替身不发起请求");
    },
    streamText: () => {
      throw new Error("测试替身不发起请求");
    },
  } as unknown as Model;
}

function catalogEntry(
  providerId: string,
  modelId: string,
  reasoningLevels: string[],
): ModelCatalogEntry {
  return { providerId, modelId, reasoningLevels, current: false };
}
