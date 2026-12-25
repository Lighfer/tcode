import assert from "node:assert/strict";
import test from "node:test";
import { parseProviderConfig } from "@tcode/provider";
import { runWithModelInvocationContext, type ModelStreamEvent } from "@tcode/contracts";
import { AiSdkModelAdapter } from "./runner.js";
import type { AiSdkStreamTextResult } from "./runner-runtime.js";

function createAdapter(streamState: {
  innerClosed: boolean;
  innerClosedWithAbortedSignal: boolean;
  consumeCalled: boolean;
  yieldedTextDeltas: number;
}) {
  const adapter = new AiSdkModelAdapter({
    env: {},
    streamIdleTimeoutMs: 60_000,
    runtime: {
      generateText: async () => {
        throw new Error("generateText must not be used");
      },
      streamText: (options) =>
        ({
          fullStream: (async function* () {
            try {
              yield { type: "start" };
              yield { type: "text-start", id: "text-1" };
              for (const text of ["first", "second", "third"]) {
                streamState.yieldedTextDeltas += 1;
                yield { type: "text-delta", id: "text-1", text };
              }
            } finally {
              streamState.innerClosed = true;
              streamState.innerClosedWithAbortedSignal = options.abortSignal?.aborted === true;
            }
          })(),
          consumeStream: async () => {
            streamState.consumeCalled = true;
          },
        }) as unknown as AiSdkStreamTextResult,
    },
  });
  return adapter;
}

test("消费者中止请求信号后提前 return，适配层中止底层流并等待内层清理收口", async () => {
  const streamState = {
    innerClosed: false,
    innerClosedWithAbortedSignal: false,
    consumeCalled: false,
    yieldedTextDeltas: 0,
  };
  const adapter = createAdapter(streamState);
  const providerConfig = parseProviderConfig({
    group: "standard-personal",
    access: { type: "api-key", apiKey: "sk-test" },
    api: { type: "openai-chat-completions", baseUrl: "http://127.0.0.1:9/v1" },
  });
  const model = adapter.createModel({
    providerId: "test-provider",
    modelId: "test-model",
    providerConfig,
    modelConfig: {
      enabled: true,
      properties: {
        requiresMfjsToolSchema: false,
        contextWindow: 128_000,
        inputFormat: {
          supportsText: true,
          supportsImage: false,
          supportsVideo: false,
          supportsAudio: false,
          supportsPdf: false,
        },
        outputFormat: { supportsText: true },
        supportsToolCall: true,
        supportsJsonSchemaOutput: false,
        supportsNativeWebSearch: false,
        supportsMidConversationSystem: false,
      },
      optionSpecs: {
        reasoningLevel: {
          values: ["high"],
          map: '{"reasoning":{"effort":reasoningLevel}}',
        },
        maxOutputTokens: {
          max: 4096,
          map: '{"max_tokens":maxOutputTokens}',
        },
      },
    } as never,
  });
  const requestAbort = new AbortController();
  const observed: ModelStreamEvent[] = [];
  for await (const event of model.streamText({
    messages: [{ role: "user", content: "hello" }],
    options: { reasoningLevel: "high", maxOutputTokens: 64 },
    abortSignal: requestAbort.signal,
  })) {
    observed.push(event);
    if (event.type === "text_delta") {
      requestAbort.abort(new Error("repetition detected"));
      break;
    }
  }

  assert.equal(requestAbort.signal.aborted, true);
  assert.equal(streamState.innerClosedWithAbortedSignal, true);
  assert.equal(streamState.consumeCalled, true);
  assert.equal(streamState.yieldedTextDeltas, 1);
  assert.equal(observed.filter((event) => event.type === "text_delta").length, 1);
  assert.equal(streamState.innerClosed, true);
});

test("信号在等待 next() 时取消，适配层仍等待 iterator.return 并调用 consumeStream", async () => {
  let waitingNextResolve!: () => void;
  const waitingNext = new Promise<void>((resolve) => {
    waitingNextResolve = resolve;
  });
  let nextCalls = 0;
  let returnCompleted = false;
  let consumeCompleted = false;
  const adapter = new AiSdkModelAdapter({
    env: {},
    streamIdleTimeoutMs: 60_000,
    runtime: {
      generateText: async () => {
        throw new Error("generateText must not be used");
      },
      streamText: () =>
        ({
          fullStream: {
            [Symbol.asyncIterator]: () => ({
              next: () => {
                nextCalls += 1;
                if (nextCalls === 1) {
                  return Promise.resolve({ done: false, value: { type: "start" } });
                }
                waitingNextResolve();
                return new Promise<never>(() => {});
              },
              return: () =>
                new Promise((resolve) =>
                  setTimeout(() => {
                    returnCompleted = true;
                    resolve({ done: true, value: undefined });
                  }, 40),
                ),
            }),
          },
          consumeStream: async () => {
            await new Promise((resolve) => setTimeout(resolve, 30));
            consumeCompleted = true;
          },
        }) as unknown as AiSdkStreamTextResult,
    },
  });
  const providerConfig = parseProviderConfig({
    group: "standard-personal",
    access: { type: "api-key", apiKey: "sk-test" },
    api: { type: "openai-chat-completions", baseUrl: "http://127.0.0.1:9/v1" },
  });
  const model = adapter.createModel({
    providerId: "test-provider",
    modelId: "test-model",
    providerConfig,
    modelConfig: {
      enabled: true,
      properties: {
        requiresMfjsToolSchema: false,
        contextWindow: 128_000,
        inputFormat: {
          supportsText: true,
          supportsImage: false,
          supportsVideo: false,
          supportsAudio: false,
          supportsPdf: false,
        },
        outputFormat: { supportsText: true },
        supportsToolCall: true,
        supportsJsonSchemaOutput: false,
        supportsNativeWebSearch: false,
        supportsMidConversationSystem: false,
      },
      optionSpecs: {
        reasoningLevel: {
          values: ["high"],
          map: '{"reasoning":{"effort":reasoningLevel}}',
        },
        maxOutputTokens: {
          max: 4096,
          map: '{"max_tokens":maxOutputTokens}',
        },
      },
    } as never,
  });
  const requestAbort = new AbortController();
  let streamError: unknown;
  const consuming = (async () => {
    try {
      for await (const _event of model.streamText({
        messages: [{ role: "user", content: "hello" }],
        options: { reasoningLevel: "high", maxOutputTokens: 64 },
        abortSignal: requestAbort.signal,
      })) {
        // 首个 provider start 事件不产生可见事件，等待第二次 next 挂起后再取消。
      }
    } catch (error) {
      streamError = error;
    }
  })();

  await waitingNext;
  requestAbort.abort(new Error("user stopped while next pending"));
  await consuming;

  assert.ok(streamError instanceof Error);
  assert.equal(returnCompleted, true, "取消抛错路径必须等待 iterator.return 完成");
  assert.equal(consumeCompleted, true, "取消抛错路径必须调用并等待 result.consumeStream");
});

test("保留 provider 边界时消费者提前关闭，适配层返回前仍等待旧流与 consumeStream 收口", async () => {
  let returnCompleted = false;
  let consumeCompleted = false;
  const adapter = new AiSdkModelAdapter({
    env: {},
    streamIdleTimeoutMs: 60_000,
    runtime: {
      generateText: async () => {
        throw new Error("generateText must not be used");
      },
      streamText: () =>
        ({
          fullStream: {
            [Symbol.asyncIterator]: () => {
              let index = 0;
              return {
                next: () => {
                  index += 1;
                  if (index === 1)
                    return Promise.resolve({ done: false, value: { type: "start" } });
                  if (index === 2) {
                    return Promise.resolve({
                      done: false,
                      value: { type: "text-start", id: "text-1" },
                    });
                  }
                  if (index === 3) {
                    return Promise.resolve({
                      done: false,
                      value: { type: "text-delta", id: "text-1", text: "first" },
                    });
                  }
                  return new Promise<never>(() => {});
                },
                return: () =>
                  new Promise((resolve) =>
                    setTimeout(() => {
                      returnCompleted = true;
                      resolve({ done: true, value: undefined });
                    }, 40),
                  ),
              };
            },
          },
          consumeStream: async () => {
            await new Promise((resolve) => setTimeout(resolve, 30));
            consumeCompleted = true;
          },
        }) as unknown as AiSdkStreamTextResult,
    },
  });
  const providerConfig = parseProviderConfig({
    group: "standard-personal",
    access: { type: "api-key", apiKey: "sk-test" },
    api: { type: "openai-chat-completions", baseUrl: "http://127.0.0.1:9/v1" },
  });
  const model = adapter.createModel({
    providerId: "test-provider",
    modelId: "test-model",
    providerConfig,
    modelConfig: {
      enabled: true,
      properties: {
        requiresMfjsToolSchema: false,
        contextWindow: 128_000,
        inputFormat: {
          supportsText: true,
          supportsImage: false,
          supportsVideo: false,
          supportsAudio: false,
          supportsPdf: false,
        },
        outputFormat: { supportsText: true },
        supportsToolCall: true,
        supportsJsonSchemaOutput: false,
        supportsNativeWebSearch: false,
        supportsMidConversationSystem: false,
      },
      optionSpecs: {
        reasoningLevel: {
          values: ["high"],
          map: '{"reasoning":{"effort":reasoningLevel}}',
        },
        maxOutputTokens: {
          max: 4096,
          map: '{"max_tokens":maxOutputTokens}',
        },
      },
    } as never,
  });

  const yieldedTypes: string[] = [];
  await runWithModelInvocationContext({ preserveProviderStreamBoundaries: true }, async () => {
    for await (const event of model.streamText({
      messages: [{ role: "user", content: "hello" }],
      options: { reasoningLevel: "high", maxOutputTokens: 64 },
    })) {
      yieldedTypes.push(event.type);
      break;
    }
  });

  assert.equal(
    returnCompleted,
    true,
    `compact 提前关闭必须在返回前等待 iterator.return（yielded=${yieldedTypes.join(",")}）`,
  );
  assert.equal(
    consumeCompleted,
    true,
    `compact 提前关闭必须在返回前等待 consumeStream（yielded=${yieldedTypes.join(",")}）`,
  );
});
