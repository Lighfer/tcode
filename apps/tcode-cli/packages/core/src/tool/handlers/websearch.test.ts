// Provider-visible WebSearch Wrapper 与动态工作流 per-ask 预算端口测试。
import {
  InMemorySessionEventStore,
  SessionEventType,
  WebSearchInputJsonSchema,
  WebSearchInputSchema,
  WEB_SEARCH_BUDGET_EXHAUSTED_ERROR_CODE,
  createModelId,
  createModelProviderId,
  createSessionId,
  getCurrentModelInvocationContext,
  type Model,
  type ModelEvent,
  type ModelInputFormat,
  type ModelInvocationContext,
  type ModelOptions,
  type ModelProperties,
  type ModelRequest,
  type ModelResult,
  type ModelSelection,
  type WebSearchBudgetCharge,
} from "@tcode/contracts";
import { describe, expect, it, vi } from "vitest";
import { AgentRuntime } from "../../runtime.js";
import type {
  AgentRuntimeConfig,
  AgentRuntimeDeps,
  RuntimeModelFactory,
  RuntimeModelFactoryInput,
} from "../../runtime/types.js";
import { registerBuiltInTools } from "./index.js";
import { webSearchToolEntry } from "./websearch.js";
import { buildWebSearchOutput } from "./websearch-results.js";
import { createToolRegistry } from "../registry.js";

function createTestModelSelection(
  input: string | ModelSelection,
  options?: ModelSelection["options"],
): ModelSelection {
  if (typeof input !== "string") {
    return {
      providerId: input.providerId,
      modelId: input.modelId,
      ...(input.options ? { options: { ...input.options } } : {}),
    };
  }
  const separator = input.indexOf("/");
  if (separator <= 0 || separator === input.length - 1) {
    throw new Error(`Test model selection must be provider-qualified: ${input}`);
  }
  return {
    providerId: input.slice(0, separator),
    modelId: input.slice(separator + 1),
    ...(options ? { options: { ...options } } : {}),
  };
}

function createTestInputFormat(override: Partial<ModelInputFormat> = {}): ModelInputFormat {
  return {
    supportsText: true,
    supportsImage: true,
    supportsVideo: true,
    supportsAudio: false,
    supportsPdf: true,
    ...override,
  };
}

function createTestRuntimeModel(input: {
  contextWindow?: number;
  generateText: (request: ModelRequest) => Promise<ModelResult>;
  inputFormat?: Partial<ModelInputFormat>;
  maxOutputTokens?: number;
  modelId?: string;
  providerId?: string;
  properties?: ModelProperties;
  propertyOverrides?: Partial<ModelProperties>;
  options?: ModelOptions;
}): Model {
  const maxOutputTokens = input.maxOutputTokens ?? 32_000;
  const options = {
    maxOutputTokens,
    reasoningLevel: "disabled",
    ...input.options,
  };
  const model: Model = {
    providerId: createModelProviderId(input.providerId ?? "test"),
    modelId: createModelId(input.modelId ?? "model"),
    properties:
      input.properties ??
      ({
        contextWindow: input.contextWindow ?? 200_000,
        inputFormat: createTestInputFormat(input.inputFormat),
        outputFormat: { supportsText: true as const },
        supportsToolCall: true,
        supportsJsonSchemaOutput: true,
        supportsNativeWebSearch: false,
        supportsMidConversationSystem: true,
        ...input.propertyOverrides,
      } satisfies ModelProperties),
    optionSpecs: {
      reasoningLevel: { values: ["disabled"] },
      maxOutputTokens: { max: maxOutputTokens },
    },
    options,
    bind(nextOptions) {
      return createTestRuntimeModel({ ...input, options: { ...options, ...nextOptions } });
    },
    generateText: input.generateText,
    async *streamText(request) {
      const result = await input.generateText(request);
      if (result.text) {
        yield { id: "test-text", type: "text_start" };
        yield { id: "test-text", type: "text_delta", text: result.text };
        yield { id: "test-text", type: "text_end" };
      }
      yield {
        type: "finish",
        finishReason: result.finishReason,
        usage: result.usage,
      };
    },
  };
  return model;
}

interface TestModelExecutionObservation {
  factoryInput: RuntimeModelFactoryInput;
  invocationContext: ModelInvocationContext | undefined;
  model: Pick<Model, "providerId" | "modelId" | "options">;
}

function createTestModelFactory(implementation: {
  generateText?: (
    request: ModelRequest,
    observation: TestModelExecutionObservation,
  ) => Promise<ModelResult>;
  onCreate?: (input: RuntimeModelFactoryInput) => void;
  maxOutputTokens?: number | ((input: RuntimeModelFactoryInput) => number);
  properties?:
    | Partial<ModelProperties>
    | ((input: RuntimeModelFactoryInput) => Partial<ModelProperties>);
  reasoningLevels?: readonly string[] | null;
  streamText?: (
    request: ModelRequest,
    observation: TestModelExecutionObservation,
  ) => AsyncIterable<ModelEvent>;
}): RuntimeModelFactory {
  return (input) => {
    implementation.onCreate?.(input);
    const observe = (options: ModelOptions): TestModelExecutionObservation => ({
      factoryInput: input,
      invocationContext: getCurrentModelInvocationContext(),
      model: {
        providerId: createModelProviderId(input.selection.providerId),
        modelId: createModelId(input.selection.modelId),
        options,
      },
    });
    const maxOutputTokens =
      typeof implementation.maxOutputTokens === "function"
        ? implementation.maxOutputTokens(input)
        : (implementation.maxOutputTokens ?? 32_000);
    const properties =
      typeof implementation.properties === "function"
        ? implementation.properties(input)
        : implementation.properties;
    const createModel = (options: ModelOptions): Model => {
      const generateText =
        implementation.generateText === undefined
          ? async () => {
              throw new Error("测试 Model 未实现 generateText");
            }
          : (request: ModelRequest) => implementation.generateText!(request, observe(options));
      const model = createTestRuntimeModel({
        generateText,
        maxOutputTokens,
        modelId: input.selection.modelId,
        options,
        propertyOverrides: {
          supportsMidConversationSystem: false,
          ...properties,
        },
        providerId: input.selection.providerId,
      });
      const reasoningLevels =
        implementation.reasoningLevels === null
          ? (["disabled"] as const)
          : (implementation.reasoningLevels ?? (["low", "high"] as const));
      return Object.freeze({
        ...model,
        optionSpecs: Object.freeze({
          ...model.optionSpecs,
          reasoningLevel: Object.freeze({
            values: Object.freeze([...reasoningLevels]),
          }),
        }),
        bind(nextOptions) {
          return createModel({ ...options, ...nextOptions });
        },
        ...(implementation.streamText
          ? {
              streamText: (request: ModelRequest) =>
                implementation.streamText!(request, observe(options)),
            }
          : {}),
      });
    };
    return createModel({
      ...input.selection.options,
      reasoningLevel:
        input.selection.options?.reasoningLevel ??
        (implementation.reasoningLevels === null
          ? ["disabled"]
          : (implementation.reasoningLevels ?? ["low", "high"])
        ).at(-1)!,
    });
  };
}

function createTestAgentRuntime(
  sessionId: ConstructorParameters<typeof AgentRuntime>[0],
  config: Omit<AgentRuntimeConfig, "modelSelection"> &
    Partial<Pick<AgentRuntimeConfig, "modelSelection">>,
  deps: Omit<AgentRuntimeDeps, "modelFactory"> & Partial<Pick<AgentRuntimeDeps, "modelFactory">>,
): AgentRuntime {
  const modelSelection =
    config.modelSelection ?? createTestModelSelection("test/default-runtime-model");
  const modelFactory = deps.modelFactory ?? createTestModelFactory({});
  return new AgentRuntime(sessionId, { ...config, modelSelection }, { ...deps, modelFactory });
}

const modelSelection: ModelSelection = {
  providerId: "deepseek" as never,
  modelId: "deepseek-chat" as never,
};

function createRuntime(
  sessionId: string,
  config: Partial<AgentRuntimeConfig> = {},
  deps: Partial<AgentRuntimeDeps> = {},
): AgentRuntime {
  return createTestAgentRuntime(
    createSessionId(sessionId),
    {
      modelSelection: createTestModelSelection(modelSelection),
      ...config,
    },
    {
      eventStore: new InMemorySessionEventStore({ retention: "unbounded" }),
      ...deps,
    },
  );
}

describe("provider-visible WebSearch wrapper", () => {
  it("exposes WebSearch schema without unsupported provider-native no-op options", () => {
    const properties = WebSearchInputJsonSchema.properties as Record<string, unknown>;

    expect(properties.query).toBeDefined();
    expect(properties.allowed_domains).toBeDefined();
    expect(properties.blocked_domains).toBeDefined();
    expect(properties.allowedDomains).toBeUndefined();
    expect(properties.blockedDomains).toBeUndefined();
    expect(properties.maxUses).toBeUndefined();
    expect(properties.searchContextSize).toBeUndefined();
    expect(properties.numResults).toBeUndefined();
    expect(properties.safeSearch).toBeUndefined();
  });

  it("validates provider-visible search options", () => {
    expect(
      WebSearchInputSchema.safeParse({
        allowed_domains: ["example.com"],
        maxUses: 3,
        query: "latest tcode",
      }).success,
    ).toBe(true);
    expect(
      WebSearchInputSchema.safeParse({
        query: "latest tcode",
        searchContextSize: "high",
      }).success,
    ).toBe(false);
    expect(
      WebSearchInputSchema.safeParse({
        maxUses: 9,
        query: "latest tcode",
      }).success,
    ).toBe(false);
    expect(
      WebSearchInputSchema.safeParse({
        allowed_domains: ["example.com"],
        blocked_domains: ["blocked.example"],
        query: "latest tcode",
      }).success,
    ).toBe(true);
    expect(
      webSearchToolEntry.validateInput?.({
        allowed_domains: ["example.com"],
        blocked_domains: ["blocked.example"],
        query: "latest tcode",
      }),
    ).toEqual({
      result: false,
      errorCode: 2,
      message: "Error: Cannot specify both allowed_domains and blocked_domains in the same request",
    });
    expect(
      WebSearchInputSchema.safeParse({
        allowed_domains: ["https://example.com"],
        query: "latest tcode",
      }).success,
    ).toBe(true);
    expect(
      WebSearchInputSchema.safeParse({
        allowed_domains: Array.from({ length: 21 }, (_, index) => `example-${index}.com`),
        query: "latest tcode",
      }).success,
    ).toBe(true);
  });

  it("describes public WebSearch citation and domain guidance", () => {
    const description = webSearchToolEntry.metadata.description;
    const instructions = webSearchToolEntry.metadata.modelInstructions?.join("\n") ?? "";
    const prompt = `${description}\n${instructions}`;

    expect(prompt).toContain("Sources:");
    expect(prompt).toContain("markdown links");
    expect(prompt).toContain("allowed_domains");
    expect(prompt).toContain("blocked_domains");
    expect(prompt).toContain("current month");
    expect(prompt).toContain("US-only");
  });

  it("dynamically reflects the active month in WebSearch description when time advances", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2027, 1, 15, 12, 0, 0));
      const getProviderDescription = () => {
        const registry = createToolRegistry();
        registerBuiltInTools(registry, { includeAgent: true });
        return registry.toContracts().find((tool) => tool.name === "WebSearch")?.description ?? "";
      };

      const february = getProviderDescription();
      expect(february).toContain(
        "- The current month is February 2027 — use this when searching for recent information.",
      );

      vi.setSystemTime(new Date(2027, 2, 15, 12, 0, 0));
      expect(getProviderDescription()).toContain(
        "- The current month is March 2027 — use this when searching for recent information.",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("registers WebSearch as a client-side built-in tool", () => {
    const registry = createToolRegistry();
    registerBuiltInTools(registry, { includeAgent: true });

    expect(registry.has("WebSearch")).toBe(true);
    expect(registry.has("web_search")).toBe(false);
    expect(registry.toContracts()).toContainEqual(
      expect.objectContaining({
        executionMode: "client",
        name: "WebSearch",
        providerNative: undefined,
      }),
    );
  });

  it("keeps non-execution inventory independent from a model", () => {
    const runtime = createRuntime("runtime-websearch-client-wrapper");
    const tools = runtime.getTools();

    expect(runtime.getToolRegistry().has("WebSearch")).toBe(true);
    expect(tools).toContainEqual(
      expect.objectContaining({
        executionMode: "client",
        name: "WebSearch",
        providerNative: undefined,
      }),
    );
    expect(tools.some((tool) => tool.name === "web_search")).toBe(false);
  });

  it("filters execution tools only from the current Active Model property", () => {
    const runtime = createRuntime("runtime-websearch-active-model");
    const createModel = (supportsNativeWebSearch: boolean) =>
      createTestRuntimeModel({
        generateText: async () => ({ finishReason: "stop", text: "", usage: {} }),
        propertyOverrides: { supportsNativeWebSearch },
      });

    expect(runtime.getTools(createModel(true)).some((tool) => tool.name === "WebSearch")).toBe(
      true,
    );
    expect(runtime.getTools(createModel(false)).some((tool) => tool.name === "WebSearch")).toBe(
      false,
    );
  });

  it("normalizes legacy web_search allowlist aliases to WebSearch", () => {
    expect(
      createRuntime("runtime-websearch-explore", {
        toolset: "explore",
        toolAllowlist: ["Read", "Glob", "Grep", "WebSearch"],
      })
        .getTools()
        .some((tool) => tool.name === "WebSearch"),
    ).toBe(true);
    expect(
      createRuntime("runtime-websearch-explore-provider-alias", {
        toolset: "explore",
        toolAllowlist: ["Read", "Glob", "Grep", "web_search"],
      })
        .getTools()
        .some((tool) => tool.name === "WebSearch"),
    ).toBe(true);
    expect(
      createRuntime("runtime-websearch-explore-deny", {
        toolset: "explore",
        toolAllowlist: ["Read", "Glob", "Grep"],
      })
        .getTools()
        .some((tool) => tool.name === "WebSearch"),
    ).toBe(false);
    expect(
      createRuntime("runtime-websearch-allowlist-deny", {
        toolAllowlist: ["Read"],
      })
        .getTools()
        .some((tool) => tool.name === "WebSearch"),
    ).toBe(false);
    expect(
      createRuntime("runtime-websearch-allowlist-public", {
        toolAllowlist: ["WebSearch"],
      })
        .getTools()
        .some((tool) => tool.name === "WebSearch"),
    ).toBe(true);
    expect(
      createRuntime("runtime-websearch-allowlist-provider", {
        toolAllowlist: ["web_search"],
      })
        .getTools()
        .some((tool) => tool.name === "WebSearch"),
    ).toBe(true);
  });

  it("runs an internal streaming provider-native web_search request from the WebSearch handler", async () => {
    const sessionId = createSessionId("runtime-websearch-handler-side-request");
    const eventStore = new InMemorySessionEventStore({ retention: "unbounded" });
    const requests: any[] = [];
    let mainRequestCount = 0;
    const runtime = createTestAgentRuntime(
      sessionId,
      { modelSelection: createTestModelSelection(modelSelection) },
      {
        eventStore,
        modelFactory: createTestModelFactory({
          properties: { supportsNativeWebSearch: true },
          async generateText(_request: any, observation) {
            if (observation.invocationContext?.metadata?.querySource === "web_search_tool") {
              throw new Error("WebSearch side request must use streamText");
            }

            mainRequestCount++;
            if (mainRequestCount === 1) {
              return {
                finishReason: "tool-calls",
                providerMetadata: undefined,
                text: "",
                toolCalls: [
                  {
                    id: "call_websearch",
                    input: {
                      allowed_domains: ["example.com"],
                      query: "latest tcode",
                    },
                    name: "WebSearch",
                  },
                ],
                usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
              };
            }

            return {
              finishReason: "stop",
              providerMetadata: undefined,
              text: "Final answer with sources",
              usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            };
          },
          async *streamText(request: any, observation) {
            requests.push({ observation, request });
            if (observation.invocationContext?.metadata?.querySource !== "web_search_tool") {
              throw new Error("Unexpected streaming request");
            }

            yield { type: "start" };
            yield { id: "text_1", type: "text_start" };
            yield {
              id: "text_1",
              text: "Search summary from [Example](https://example.com)",
              type: "text_delta",
            };
            yield { id: "text_1", type: "text_end" };
            yield {
              finishReason: "stop",
              providerMetadata: { rawFinishReason: "end_turn" },
              type: "finish",
              usage: {
                inputTokens: 5,
                outputTokens: 7,
                serverToolUse: { webSearchRequests: 1 },
                totalTokens: 12,
              },
            };
          },
        } as never),
      },
    );

    await runtime.executeTurn("Search current TCode info");

    const innerRequest = requests.find(
      ({ observation }) =>
        observation.invocationContext?.metadata?.querySource === "web_search_tool",
    )?.request;
    expect(innerRequest.messages).toEqual([
      {
        content: "You are an assistant for performing a web search tool use.",
        role: "system",
      },
      { content: "Perform a web search for the query: latest tcode", role: "user" },
    ]);
    expect(innerRequest.tools.map((tool: any) => tool.name)).toEqual(["web_search"]);
    expect(innerRequest.tools[0]).toMatchObject({
      executionMode: "providerNative",
      providerNative: expect.objectContaining({
        args: expect.objectContaining({
          allowedDomains: ["example.com"],
          maxUses: 8,
        }),
        logicalName: "WebSearch",
        providerToolName: "web_search",
      }),
    });
    expect(innerRequest.tools[0].providerNative.args).not.toHaveProperty("searchContextSize");
    expect(innerRequest.toolChoice).toBeUndefined();
    expect(innerRequest.options).toEqual({
      maxOutputTokens: 4_096,
      reasoningLevel: "low",
    });

    const storedEvents = await eventStore.getEvents(sessionId);
    expect(
      storedEvents.some(
        (event: any) =>
          event.type === SessionEventType.ToolCallStarted &&
          event.payload?.toolName === "WebSearch",
      ),
    ).toBe(true);
    expect(
      storedEvents.some(
        (event: any) =>
          event.type === SessionEventType.ToolCallResult &&
          event.payload?.toolCallId === "call_websearch",
      ),
    ).toBe(true);
  });

  it("refreshes provider runtime headers before the WebSearch internal model request", async () => {
    const sessionId = createSessionId("runtime-websearch-refresh-runtime-headers");
    const eventStore = new InMemorySessionEventStore({ retention: "unbounded" });
    const startPlanModelSelection: ModelSelection = {
      providerId: "account:zai-start-plan" as never,
      modelId: "GLM-5.1" as never,
    };
    const refreshes: string[] = [];
    const requests: any[] = [];
    let mainRequestCount = 0;
    const runtime = createTestAgentRuntime(
      sessionId,
      { modelSelection: createTestModelSelection(startPlanModelSelection) },
      {
        eventStore,
        providerRuntimeHeadersPort: {
          shouldRefreshBeforeModelRequest: ({ providerId }) =>
            providerId === "account:zai-start-plan",
          async refreshBeforeModelRequest(input) {
            refreshes.push(`${input.providerId}:${input.reason}`);
            return {
              headersApplied: true,
            };
          },
        },
        modelFactory: createTestModelFactory({
          properties: { supportsNativeWebSearch: true },
          async generateText(request: any, observation) {
            if (observation.invocationContext?.metadata?.querySource === "web_search_tool") {
              throw new Error("WebSearch side request must use streamText");
            }

            requests.push({ observation, request });
            mainRequestCount++;
            if (mainRequestCount === 1) {
              return {
                finishReason: "tool-calls",
                providerMetadata: undefined,
                text: "",
                toolCalls: [
                  {
                    id: "call_websearch",
                    input: { query: "latest tcode" },
                    name: "WebSearch",
                  },
                ],
                usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
              };
            }

            return {
              finishReason: "stop",
              providerMetadata: undefined,
              text: "Final answer with sources",
              usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            };
          },
          async *streamText(request: any, observation) {
            requests.push({ observation, request });
            if (observation.invocationContext?.metadata?.querySource !== "web_search_tool") {
              throw new Error("Unexpected streaming request");
            }
            await observation.invocationContext?.refreshRuntimeHeadersBeforeAttempt?.({
              attempt: 1,
              abortSignal: request.abortSignal,
              providerId: String(observation.model.providerId),
              modelId: String(observation.model.modelId),
              traceContext: observation.invocationContext.traceContext,
            });
            yield { type: "start" };
            yield { id: "text_1", type: "text_start" };
            yield {
              id: "text_1",
              text: "Search summary from [Example](https://example.com)",
              type: "text_delta",
            };
            yield { id: "text_1", type: "text_end" };
            yield {
              finishReason: "stop",
              providerMetadata: { rawFinishReason: "end_turn" },
              type: "finish",
              usage: {
                inputTokens: 5,
                outputTokens: 7,
                serverToolUse: { webSearchRequests: 1 },
                totalTokens: 12,
              },
            };
          },
        } as never),
      },
    );

    await runtime.executeTurn("Search current TCode info");

    const innerRequest = requests.find(
      ({ observation }) =>
        observation.invocationContext?.metadata?.querySource === "web_search_tool",
    );
    expect(
      typeof innerRequest?.observation.invocationContext?.refreshRuntimeHeadersBeforeAttempt,
    ).toBe("function");
    expect(refreshes).toEqual(["account:zai-start-plan:model-request"]);
  });

  it("formats WebSearch tool results with markdown sources reminder", () => {
    const text = webSearchToolEntry.formatModelContent?.({
      durationMs: 10,
      modelUsage: {
        inputTokens: 5,
        outputTokens: 7,
        serverToolUse: { webSearchRequests: 1 },
        totalTokens: 12,
      },
      query: "latest tcode",
      results: [{ title: "Example", url: "https://example.com" }],
      sources: [],
      webSearchRequests: 1,
    });

    expect(String(text)).toContain('Web search results for query: "latest tcode"');
    expect(String(text)).toContain("- [Example](https://example.com)");
    expect(String(text)).toContain("markdown hyperlinks");
  });

  it("extracts typed provider WebSearch results from content wrappers", () => {
    const output = buildWebSearchOutput(
      { query: "latest tcode" },
      {
        finishReason: "stop",
        model: modelSelection,
        providerMetadata: undefined,
        text: "",
        toolResults: [
          {
            id: "server_search_1",
            name: "web_search",
            output: {
              content: [
                {
                  title: "Wrapped Example",
                  type: "web_search_result",
                  url: "https://example.com/wrapped",
                },
              ],
            },
            providerExecuted: true,
          },
        ],
        usage: {
          inputTokens: 1,
          outputTokens: 1,
          totalTokens: 2,
          serverToolUse: { webSearchRequests: 1 },
        },
      },
      Date.now(),
    );

    expect(output.results).toContainEqual({
      title: "Wrapped Example",
      url: "https://example.com/wrapped",
    });
    expect(output.sources).toContainEqual({
      title: "Wrapped Example",
      url: "https://example.com/wrapped",
    });
  });

  it("extracts markdown sources from streaming WebSearch summaries", () => {
    const output = buildWebSearchOutput(
      { query: "latest tcode" },
      {
        finishReason: "stop",
        model: modelSelection,
        providerMetadata: undefined,
        text: "Search summary from [Example](https://example.com).",
        usage: {
          inputTokens: 1,
          outputTokens: 1,
          totalTokens: 2,
          serverToolUse: { webSearchRequests: 1 },
        },
      },
      Date.now(),
    );

    expect(output.sources).toContainEqual({
      title: "Example",
      url: "https://example.com",
    });
  });
});

describe("WebSearch per-ask budget port", () => {
  function budgetContext(charge: () => WebSearchBudgetCharge) {
    const streamText = vi.fn(() => {
      throw new Error("internal request sent");
    });
    const webSearchBudget = { charge: vi.fn(charge) };
    const context = {
      toolCallId: "call_budget",
      model: {
        properties: { supportsNativeWebSearch: true },
        optionSpecs: { reasoningLevel: { values: ["none"] }, maxOutputTokens: { max: 4096 } },
        streamText,
      },
      webSearchBudget,
    };
    return { context, streamText, webSearchBudget };
  }

  it("refuses without sending a request once the budget is used up", async () => {
    const { context, streamText, webSearchBudget } = budgetContext(() => ({
      kind: "exhausted",
      limit: 2,
      message: "Search budget exhausted",
    }));

    const result = await webSearchToolEntry.handler({ query: "void" }, context as never);

    expect(result).toEqual({
      result: false,
      errorCode: WEB_SEARCH_BUDGET_EXHAUSTED_ERROR_CODE,
      message: "Search budget exhausted",
    });
    expect(webSearchBudget.charge).toHaveBeenCalledTimes(1);
    expect(streamText).not.toHaveBeenCalled();
  });

  it("sends the request when the call is charged", async () => {
    const { context, streamText } = budgetContext(() => ({ kind: "charged" }));

    await expect(webSearchToolEntry.handler({ query: "q" }, context as never)).rejects.toThrow(
      "internal request sent",
    );
    expect(streamText).toHaveBeenCalledTimes(1);
  });
});
