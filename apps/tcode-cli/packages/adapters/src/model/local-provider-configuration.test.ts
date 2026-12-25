import { afterEach, describe, expect, it } from "vitest";
import { generateText, streamText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import type { RegistryProviderConfig } from "@tcode/provider";
import {
  AiSdkModelAdapterError,
  createLocalProviderConfigurationErrorContext,
  isLocalProviderConfigurationError,
} from "./errors.js";
import { classifyModelFailure } from "./failure-classifier.js";
import { AiSdkModelExecution } from "./model-execution.js";
import { detectProviderBusinessFinishError } from "./provider-finish-business-error.js";

const OPTION_SPECS = {
  reasoningLevel: { map: '{"reasoning":{"effort":reasoningLevel}}' },
  maxOutputTokens: { map: '{"max_tokens":maxOutputTokens}' },
};

function providerConfig(apiKey: string | undefined): RegistryProviderConfig {
  return {
    access: { type: "api-key", ...(apiKey === undefined ? {} : { apiKey }) },
    api: { type: "openai-chat-completions", baseUrl: "http://127.0.0.1:9/v1" },
  } as unknown as RegistryProviderConfig;
}

function createBoundExecution(apiKey: string | undefined) {
  let transportCalls = 0;
  const execution = new AiSdkModelExecution(
    { env: {} },
    {
      transport: async () => {
        transportCalls += 1;
        throw new Error("unexpected network call");
      },
    },
  );
  const bound = execution.bindModel({
    providerId: "local-openai",
    modelId: "model-a",
    providerConfig: providerConfig(apiKey),
    supportsJsonSchemaOutput: false,
    optionSpecs: OPTION_SPECS,
  });
  return { bound, transportCalls: () => transportCalls };
}

const originalOpenAIKey = process.env.OPENAI_API_KEY;

afterEach(() => {
  if (originalOpenAIKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalOpenAIKey;
});

describe("local provider credential configuration", () => {
  it.each([undefined, "", "   ", "sk-\nnewline", "sk-中文", "sk-\u0000nul"])(
    "rejects missing or unencodable API key %j before creating a request",
    (apiKey) => {
      const { bound, transportCalls } = createBoundExecution(apiKey);
      let caught: unknown;
      try {
        bound.resolveRequest({
          options: { maxOutputTokens: 64, reasoningLevel: "high" },
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(AiSdkModelAdapterError);
      expect(isLocalProviderConfigurationError(caught)).toBe(true);
      expect((caught as AiSdkModelAdapterError).context).toMatchObject({
        providerId: "local-openai",
        modelId: "model-a",
        reason: "provider_not_configured",
        retryable: false,
        source: "runtime",
      });
      expect((caught as Error).message).toMatch(/API key.*provider configuration/i);
      if (typeof apiKey === "string" && apiKey.trim().length > 0) {
        expect((caught as Error).message).not.toContain(apiKey);
      }
      expect(transportCalls()).toBe(0);
    },
  );

  it("keeps a valid configured API key accepted", () => {
    const { bound, transportCalls } = createBoundExecution("sk-valid-123");
    const resolved = bound.resolveRequest({
      options: { maxOutputTokens: 64, reasoningLevel: "high" },
    });
    expect(resolved.providerId).toBe("local-openai");
    expect(resolved.modelId).toBe("model-a");
    expect(transportCalls()).toBe(0);
  });

  it("classifies the real SDK missing-key error as a local provider configuration failure", async () => {
    delete process.env.OPENAI_API_KEY;
    const fetchCalls: Array<RequestInfo | URL> = [];
    const provider = createOpenAI({
      apiKey: undefined,
      baseURL: "http://127.0.0.1:9/v1",
      fetch: async (input) => {
        fetchCalls.push(input);
        throw new Error("unexpected network call");
      },
    });
    const error = await generateText({
      model: provider.responses("model-a"),
      prompt: "hello",
    }).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toMatchObject({ name: "AI_LoadAPIKeyError" });
    expect(fetchCalls).toHaveLength(0);
    expect(classifyModelFailure(error)).toEqual({
      code: "provider_not_configured",
      message:
        "Model provider is missing or has an invalid API key. Check the provider configuration.",
      reason: "provider_not_configured",
      retryReason: "auth_refresh",
      retryable: false,
      statusCode: undefined,
    });
  });

  it.each(["sk-\nnewline", "sk-中文", "sk-\u0000nul"])(
    "classifies the real SDK unencodable API key error %j before fetch",
    async (apiKey) => {
      const fetchCalls: Array<RequestInfo | URL> = [];
      const provider = createOpenAI({
        apiKey,
        baseURL: "http://127.0.0.1:9/v1",
        fetch: async (input) => {
          fetchCalls.push(input);
          throw new Error("unexpected network call");
        },
      });
      const error = await generateText({
        model: provider.responses("model-a"),
        prompt: "hello",
      }).then(
        () => undefined,
        (caught: unknown) => caught,
      );

      expect(error).toMatchObject({ name: "TypeError" });
      expect(fetchCalls).toHaveLength(0);
      const classified = classifyModelFailure(error);
      expect(classified).toEqual({
        code: "provider_not_configured",
        message:
          "Model provider is missing or has an invalid API key. Check the provider configuration.",
        reason: "provider_not_configured",
        retryReason: "auth_refresh",
        retryable: false,
        statusCode: undefined,
      });
      expect(classified.message).not.toContain(apiKey);
    },
  );

  it("does not rebuild a business error for SDK streaming credential error chunks", async () => {
    delete process.env.OPENAI_API_KEY;
    const provider = createOpenAI({
      apiKey: undefined,
      baseURL: "http://127.0.0.1:9/v1",
      fetch: async () => {
        throw new Error("unexpected network call");
      },
    });
    const result = streamText({
      model: provider.responses("model-a"),
      prompt: "hello",
    });
    let streamError: unknown;
    for await (const part of result.fullStream) {
      if (part.type === "error") {
        streamError = part.error;
        break;
      }
    }

    expect(streamError).toMatchObject({ name: "AI_LoadAPIKeyError" });
    expect(
      detectProviderBusinessFinishError({
        providerId: "local-openai",
        providerKind: "openai",
        source: { type: "error", error: streamError },
      }),
    ).toBeUndefined();
    expect(classifyModelFailure(streamError)).toMatchObject({
      code: "provider_not_configured",
      reason: "provider_not_configured",
      retryable: false,
    });
  });

  it("lets an aborted signal win over a real SDK local credential error", async () => {
    delete process.env.OPENAI_API_KEY;
    const provider = createOpenAI({
      apiKey: undefined,
      baseURL: "http://127.0.0.1:9/v1",
      fetch: async () => {
        throw new Error("unexpected network call");
      },
    });
    const error = await generateText({
      model: provider.responses("model-a"),
      prompt: "hello",
    }).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    const controller = new AbortController();
    controller.abort();

    expect(classifyModelFailure(error, controller.signal)).toMatchObject({
      code: "model_request_cancelled",
      reason: "cancelled",
      retryable: false,
    });
  });

  it.each([401, 403])("keeps HTTP %i attribution as provider auth failure", async (statusCode) => {
    const provider = createOpenAI({
      apiKey: "sk-test",
      baseURL: "http://127.0.0.1:9/v1",
      fetch: async () =>
        new Response(JSON.stringify({ error: { message: "unauthorized" } }), {
          status: statusCode,
          headers: { "content-type": "application/json" },
        }),
    });
    const error = await generateText({
      model: provider.responses("model-a"),
      prompt: "hello",
    }).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(classifyModelFailure(error)).toMatchObject({
      code: "provider_not_configured",
      reason: "auth_failed",
      retryable: false,
      statusCode,
    });
  });

  it("never rebuilds a local configuration error as a provider business error", () => {
    const localError = new AiSdkModelAdapterError(
      "provider_not_configured",
      "Model provider is missing an API key.",
      {
        context: createLocalProviderConfigurationErrorContext({
          modelId: "model-a" as never,
          providerId: "local-openai",
        }),
      },
    );
    const wrapped = new Error("wrapped", { cause: localError });

    expect(
      detectProviderBusinessFinishError({
        providerId: "local-openai",
        providerKind: "openai",
        source: { type: "error", error: wrapped },
      }),
    ).toBeUndefined();
    expect(
      detectProviderBusinessFinishError({
        providerId: "local-openai",
        providerKind: "openai",
        source: { type: "finish", error: localError },
      }),
    ).toBeUndefined();
  });
});
