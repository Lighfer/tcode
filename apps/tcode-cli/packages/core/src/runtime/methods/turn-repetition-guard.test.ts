import assert from "node:assert/strict";
import test from "node:test";
import type { ModelEvent } from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import { executeStreamingModelRequest } from "./model-stream-execution.js";
import {
  createModelStepRepetitionGuard,
  recordRepetitionLoopFailure,
  takePendingAnomalyGuardMarkers,
} from "./turn-repetition-guard.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";
import {
  createRepetitionLoopDetector,
  isModelRepetitionLoopError,
} from "../helpers/repetition-loop.js";

const LOOP = "Go. Emit. Now. ";

function createHarness(aborted = false) {
  const controller = new AbortController();
  if (aborted) controller.abort();
  const warnings: Array<Record<string, unknown>> = [];
  const appendedEvents: Array<Record<string, unknown>> = [];
  const runtime = {
    config: {},
    logger: {
      warn: (_message: string, context: Record<string, unknown>) => {
        warnings.push(context);
      },
    },
    createEvent: (type: string, payload: Record<string, unknown>, traceContext: unknown) => ({
      type,
      payload,
      traceContext,
    }),
    appendEvent: async (event: Record<string, unknown>) => {
      appendedEvents.push(event);
    },
  } as unknown as AgentRuntimeInternal;
  const state = {
    events: [],
    repetitionLoopResendCount: undefined,
    pendingAnomalyGuardMarkers: undefined,
    turnAbortSignal: controller.signal,
  } as unknown as RegularTurnLoopState;
  return { state, runtime, warnings, appendedEvents, controller };
}

function expectRepetitionError(run: () => void): void {
  assert.throws(run, (error: unknown) => isModelRepetitionLoopError(error));
}

function triggerTextLoop(guard: ReturnType<typeof createModelStepRepetitionGuard>): unknown {
  let error: unknown;
  try {
    for (let index = 0; index < 6_000; index += 1) guard.onTextDelta(LOOP);
  } catch (caught) {
    error = caught;
  }
  assert.ok(isModelRepetitionLoopError(error));
  return error;
}

test("思考、正文和工具参数重复分别触发可恢复的重复错误", () => {
  const text = createHarness();
  expectRepetitionError(() => {
    const guard = createModelStepRepetitionGuard(text.runtime, text.state);
    for (let index = 0; index < 6_000; index += 1) guard.onReasoningDelta(LOOP);
  });

  const toolInput = createHarness();
  expectRepetitionError(() => {
    const guard = createModelStepRepetitionGuard(toolInput.runtime, toolInput.state);
    for (let index = 0; index < 6_000; index += 1) {
      guard.onToolInputDelta("write-1", LOOP);
    }
  });

  const visibleText = createHarness();
  triggerTextLoop(createModelStepRepetitionGuard(visibleText.runtime, visibleText.state));
});

test("重复错误首次触发占用一次重发预算并写异常事件", async () => {
  const harness = createHarness();
  const guard = createModelStepRepetitionGuard(harness.runtime, harness.state);
  let error: unknown;
  try {
    for (let index = 0; index < 6_000; index += 1) guard.onTextDelta(LOOP);
  } catch (caught) {
    error = caught;
  }
  assert.ok(isModelRepetitionLoopError(error));

  const shouldRecover = await recordRepetitionLoopFailure(
    harness.runtime,
    harness.state,
    error,
    {} as never,
  );

  assert.equal(shouldRecover, true);
  assert.equal(harness.state.repetitionLoopResendCount, 1);
  assert.equal(harness.appendedEvents.length, 1);
  assert.deepEqual(harness.appendedEvents[0]?.payload, {
    category: "repetition_loop",
    severity: "warning",
    observedCount: 1,
    warningInjected: false,
  });
  assert.deepEqual(harness.state.pendingAnomalyGuardMarkers, ["repetition_loop_resend"]);
});

test("默认预算为 2 次，耗尽后不再检测和重发并允许回复正常结束", async () => {
  const harness = createHarness();
  const firstError = triggerTextLoop(
    createModelStepRepetitionGuard(harness.runtime, harness.state),
  );
  assert.equal(
    await recordRepetitionLoopFailure(harness.runtime, harness.state, firstError, {} as never),
    true,
  );

  const secondError = triggerTextLoop(
    createModelStepRepetitionGuard(harness.runtime, harness.state),
  );
  assert.equal(
    await recordRepetitionLoopFailure(harness.runtime, harness.state, secondError, {} as never),
    true,
  );
  assert.equal(harness.state.repetitionLoopResendCount, 2);

  const inactiveGuard = createModelStepRepetitionGuard(harness.runtime, harness.state);
  for (let index = 0; index < 6_000; index += 1) inactiveGuard.onTextDelta(LOOP);
  assert.equal(harness.appendedEvents.length, 2);
});

test("用户 abort 优先于重复失败记录，不消耗重发预算", async () => {
  const harness = createHarness(true);
  const guard = createModelStepRepetitionGuard(harness.runtime, harness.state);
  let error: unknown;
  try {
    for (let index = 0; index < 6_000; index += 1) guard.onTextDelta(LOOP);
  } catch (caught) {
    error = caught;
  }
  assert.ok(isModelRepetitionLoopError(error));

  const shouldRecover = await recordRepetitionLoopFailure(
    harness.runtime,
    harness.state,
    error,
    {} as never,
  );

  assert.equal(shouldRecover, false);
  assert.equal(harness.state.repetitionLoopResendCount, undefined);
  assert.deepEqual(harness.appendedEvents, []);
  assert.equal(harness.state.pendingAnomalyGuardMarkers, undefined);
});

test("重复异常日志预览先脱敏，不写入原始凭据片段", async () => {
  const harness = createHarness();
  const guard = createModelStepRepetitionGuard(harness.runtime, harness.state);
  const secret = "sk-test-REPETITION-SECRET-123456";
  const loopingSecret = `apiKey=${secret}\n`.repeat(200);
  let error: unknown;
  try {
    guard.onTextDelta(loopingSecret);
  } catch (caught) {
    error = caught;
  }
  assert.equal(isModelRepetitionLoopError(error), true);
  assert.equal(
    await recordRepetitionLoopFailure(harness.runtime, harness.state, error, {} as never),
    true,
  );
  const preview = String(harness.warnings[0]?.unitPreview ?? "");
  assert.equal(preview.includes(secret), false);
  assert.match(preview, /\*\*\*REDACTED\*\*\*/u);
});

test("重复异常不记录任意格式的项目文本、推理或工具实参，仍保留诊断指标", () => {
  const value = "项目甲#甲7；";
  for (const stream of ["reasoning", "text", "tool_input"] as const) {
    const text = value.repeat(800);
    const detection = createRepetitionLoopDetector().observeDelta(stream, "one", text);
    assert.ok(detection);
    assert.equal(detection.stream, stream);
    assert.equal(detection.generatedChars, text.length);
    assert.ok(detection.compressionRatio !== undefined && detection.compressionRatio < 0.08);
    assert.equal(detection.unitPreview, "***REDACTED***");
    assert.equal(JSON.stringify(detection).includes("项目甲"), false);
  }
  const detector = createRepetitionLoopDetector();
  const input = JSON.stringify({ text: value });
  for (let i = 0; i < 4; i++) assert.equal(detector.observeToolCall("Write", input), undefined);
  const duplicate = detector.observeToolCall("Write", input);
  assert.equal(duplicate?.kind, "duplicate_tool_calls");
  assert.equal(duplicate?.toolName, "Write");
  assert.equal(duplicate?.unitPreview, "***REDACTED***");
  assert.equal(JSON.stringify(duplicate).includes("项目甲"), false);
});

test("重复异常日志不保留长 Bearer 与私钥主体片段", async () => {
  const longBearer = "A".repeat(240);
  const bearerHarness = createHarness();
  const bearerGuard = createModelStepRepetitionGuard(bearerHarness.runtime, bearerHarness.state);
  let bearerError: unknown;
  try {
    bearerGuard.onTextDelta(`Authorization: Bearer ${longBearer}\n`.repeat(80));
  } catch (caught) {
    bearerError = caught;
  }
  assert.equal(isModelRepetitionLoopError(bearerError), true);
  assert.equal(
    await recordRepetitionLoopFailure(
      bearerHarness.runtime,
      bearerHarness.state,
      bearerError,
      {} as never,
    ),
    true,
  );
  const bearerPreview = String(bearerHarness.warnings[0]?.unitPreview ?? "");
  assert.equal(bearerPreview.includes("A".repeat(16)), false);
  assert.match(bearerPreview, /\*\*\*REDACTED\*\*\*/u);

  const longKeyBody = "M".repeat(260);
  const keyHarness = createHarness();
  const keyGuard = createModelStepRepetitionGuard(keyHarness.runtime, keyHarness.state);
  let keyError: unknown;
  try {
    keyGuard.onToolInputDelta(
      "write-1",
      `-----BEGIN PRIVATE KEY-----\n${longKeyBody}\n-----END PRIVATE KEY-----\n`.repeat(60),
    );
  } catch (caught) {
    keyError = caught;
  }
  assert.equal(isModelRepetitionLoopError(keyError), true);
  assert.equal(
    await recordRepetitionLoopFailure(keyHarness.runtime, keyHarness.state, keyError, {} as never),
    true,
  );
  const keyPreview = String(keyHarness.warnings[0]?.unitPreview ?? "");
  assert.equal(keyPreview.includes("M".repeat(40)), false);
  assert.match(keyPreview, /\*\*\*REDACTED\*\*\*/u);
});

test("重复检测窗口起点落在行中时，带标点短秘密也不泄漏", () => {
  let randomState = 0x12345678;
  let preamble = "";
  for (let index = 0; index < 1020; index += 1) {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    preamble += "abcdefghijklmnopqrstuvwxyz0123456789"[(randomState >>> 16) % 36];
  }
  const secret = "Ab.cd:ef@12";
  const text = `${preamble}\npassword=${secret.repeat(600)}`;
  const detector = createRepetitionLoopDetector();
  const detection = detector.observeDelta("text", "key", text);
  assert.ok(detection);
  assert.equal(detection.unitPreview.includes(secret), false);
  assert.equal(detection.unitPreview.includes("cd:ef@12"), false);
  assert.match(detection.unitPreview, /\*\*\*REDACTED\*\*\*/u);
});

test("正常长表格和长代码不会误报重复", () => {
  const harness = createHarness();
  const guard = createModelStepRepetitionGuard(harness.runtime, harness.state);
  const table = Array.from(
    { length: 400 },
    (_, index) => `| case_${index} | ${(index * 37) % 101} | ${index % 3 ? "pass" : "fail"} |`,
  ).join("\n");
  const code = Array.from(
    { length: 800 },
    (_, index) => `def f${index}(x):\n    return x * ${(index * 31) % 97} + ${index}`,
  ).join("\n");
  for (let index = 0; index < table.length; index += 256) {
    guard.onTextDelta(table.slice(index, index + 256));
  }
  for (let index = 0; index < code.length; index += 256) {
    guard.onToolInputDelta("write-1", code.slice(index, index + 256));
  }
  assert.equal(harness.state.repetitionLoopResendCount, undefined);
});

test("流执行层先检测工具参数增量，检测失败时丢弃该增量且不继续读取后续事件", async () => {
  const emitted: Array<Record<string, unknown>> = [];
  let consumed = 0;
  let detached = false;
  const runtime = {
    logger: {
      debug: () => undefined,
      warn: () => undefined,
    },
    emitModelStreamingEvent: async (payload: Record<string, unknown>) => {
      emitted.push(payload);
    },
  } as unknown as AgentRuntimeInternal;
  const model = {
    streamText: () =>
      (async function* (): AsyncGenerator<ModelEvent> {
        consumed += 1;
        yield {
          type: "tool_input_start",
          id: "write-1",
          toolName: "Write",
        } as ModelEvent;
        consumed += 1;
        yield {
          type: "tool_input_delta",
          id: "write-1",
          delta: '{"content":"bad\\nline"}',
        } as ModelEvent;
        consumed += 1;
        yield {
          type: "tool_input_delta",
          id: "write-1",
          delta: '{"content":"must-not-be-consumed"}',
        } as ModelEvent;
      })(),
  };
  const error = new Error("repetition detected");
  const { state } = createHarness();

  await assert.rejects(
    executeStreamingModelRequest(runtime, {
      contextUsageBreakdown: [],
      contextUsageSnapshot: { composition: [] } as never,
      executionModelSelection: { providerId: "p", modelId: "m" },
      finishAssembly: () => undefined,
      model: model as never,
      modelInvocationContext: {} as never,
      modelRequest: {} as never,
      options: {
        assistantMessageId: "assistant-1",
        events: state.events,
        onStreamToolInputDelta: () => {
          detached = true;
          throw error;
        },
        traceContext: {} as never,
      } as never,
    }),
    (caught: unknown) => caught === error,
  );

  assert.equal(detached, true);
  assert.equal(consumed, 2);
  assert.equal(
    emitted.some(
      (payload) => payload.kind === "tool_input_delta" && String(payload.delta).includes("bad"),
    ),
    false,
  );
});

test("重复命中时先中止请求级信号，只停止当前响应消费且不取消整个回合", async () => {
  const { state, runtime } = createHarness();
  const requestAbort = new AbortController();
  let consumedAfterDetection = 0;
  let streamFinallyRan = false;
  const guard = createModelStepRepetitionGuard(runtime, state, () => {
    requestAbort.abort(new Error("repetition detected"));
  });
  const stream = (async function* (): AsyncGenerator<{ type: "text_delta"; text: string }> {
    try {
      for (let index = 0; index < 10_000; index += 1) {
        yield { type: "text_delta", text: LOOP };
      }
      consumedAfterDetection += 1;
    } finally {
      streamFinallyRan = true;
    }
  })();

  let caught: unknown;
  try {
    for await (const chunk of stream) {
      guard.onTextDelta(chunk.text);
    }
  } catch (error) {
    caught = error;
  }

  assert.equal(isModelRepetitionLoopError(caught), true);
  assert.equal(requestAbort.signal.aborted, true);
  assert.equal(state.turnAbortSignal.aborted, false);
  assert.equal(consumedAfterDetection, 0);
  assert.equal(streamFinallyRan, true);

  assert.equal(await recordRepetitionLoopFailure(runtime, state, caught, {} as never), true);
  assert.deepEqual(takePendingAnomalyGuardMarkers(state), ["repetition_loop_resend"]);
  assert.equal(takePendingAnomalyGuardMarkers(state), undefined);
});
