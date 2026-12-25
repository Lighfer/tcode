// ============================================================
// AI SDK model adapter errors
// ============================================================

import {
  ModelErrorCode,
  ModelFailureReason,
  ModelRetryReason,
  type ErrorAttribution,
  type ModelId,
  type ModelUsage,
} from "@tcode/contracts";

export const ModelErrorSource = {
  Network: "network",
  Provider: "provider",
  Runtime: "runtime",
} as const satisfies Record<string, NonNullable<ErrorAttribution["source"]>>;

export type ModelErrorSource = (typeof ModelErrorSource)[keyof typeof ModelErrorSource];

export type LocalProviderConfigurationErrorContext = Record<string, unknown> & {
  envKey?: string;
  modelId?: ModelId;
  providerId: string;
  reason: typeof ModelFailureReason.ProviderNotConfigured;
  retryable: false;
  source: typeof ModelErrorSource.Runtime;
};

export function createLocalProviderConfigurationErrorContext(
  context: Pick<LocalProviderConfigurationErrorContext, "envKey" | "modelId" | "providerId">,
): LocalProviderConfigurationErrorContext {
  // provider 缺失和鉴权配置错误发生在请求创建前，不会经过 runner 的错误归一化；
  // 必须在 Model Execution 装配边界直接保留 runtime 归因，避免监控把本地配置问题记到上游 provider。
  return {
    ...context,
    reason: ModelFailureReason.ProviderNotConfigured,
    retryable: false,
    source: ModelErrorSource.Runtime,
  };
}

export interface AiSdkModelAdapterErrorOptions {
  cause?: unknown;
  context?: Record<string, unknown>;
  usage?: ModelUsage;
}

export class AiSdkModelAdapterError extends Error {
  readonly code: ModelErrorCode;
  readonly cause?: unknown;
  readonly context?: Record<string, unknown>;
  readonly usage?: ModelUsage;

  constructor(code: ModelErrorCode, message: string, options?: AiSdkModelAdapterErrorOptions) {
    super(message);
    this.name = "AiSdkModelAdapterError";
    this.code = code;
    this.cause = options?.cause;
    this.context = options?.context;
    this.usage = options?.usage;
  }

  enrichContext(context: Record<string, unknown>): this {
    Object.assign(this, { context });
    return this;
  }
}

/**
 * 是否为请求发出前的本地 provider 配置错误（码为 provider_not_configured、runtime 归因）。
 * 这类错误可能经 AI SDK 的 stream error chunk 回到 runner，不能被当成供应商业务码重建。
 */
export function isLocalProviderConfigurationError(error: unknown): error is AiSdkModelAdapterError {
  return (
    error instanceof AiSdkModelAdapterError &&
    error.code === ModelErrorCode.ProviderNotConfigured &&
    error.context?.reason === ModelFailureReason.ProviderNotConfigured &&
    error.context.source === ModelErrorSource.Runtime
  );
}

/** 沿 cause 链找第一个本地 provider 配置错误；判定与 isLocalProviderConfigurationError 相同。 */
export function findLocalProviderConfigurationError(
  error: unknown,
  seen = new WeakSet<object>(),
): AiSdkModelAdapterError | undefined {
  if (isLocalProviderConfigurationError(error)) return error;
  if (error === null || typeof error !== "object" || seen.has(error)) return undefined;
  seen.add(error);
  const cause = (error as { cause?: unknown }).cause;
  return cause && cause !== error ? findLocalProviderConfigurationError(cause, seen) : undefined;
}

export const LOCAL_PROVIDER_CONFIGURATION_MESSAGE =
  "Model provider is missing or has an invalid API key. Check the provider configuration.";

export function createLocalProviderConfigurationError(input: {
  cause?: unknown;
  envKey?: string;
  message: string;
  modelId?: ModelId;
  providerId: string;
}): AiSdkModelAdapterError {
  return new AiSdkModelAdapterError(ModelErrorCode.ProviderNotConfigured, input.message, {
    cause: input.cause,
    context: createLocalProviderConfigurationErrorContext({
      ...(input.envKey ? { envKey: input.envKey } : {}),
      ...(input.modelId ? { modelId: input.modelId } : {}),
      providerId: input.providerId,
    }),
  });
}

/**
 * 识别真实 AI SDK 或 Header 编解码抛出的本地凭据错误。
 * 只匹配错误形状，不读取或复制 API Key 原文，供分类和流式 finish 判定共用。
 */
export function findSdkLocalProviderConfigurationError(
  error: unknown,
  seen = new WeakSet<object>(),
): Error | undefined {
  if (error instanceof Error && isSdkProviderCredentialError(error)) return error;
  if (error === null || typeof error !== "object" || seen.has(error)) return undefined;
  seen.add(error);
  const cause = (error as { cause?: unknown }).cause;
  return cause && cause !== error ? findSdkLocalProviderConfigurationError(cause, seen) : undefined;
}

function isSdkProviderCredentialError(error: Error): boolean {
  if (error.name === "AI_LoadAPIKeyError") return true;
  if (error.name !== "TypeError") return false;
  const message = error.message;
  return (
    message.includes("Cannot convert argument to a ByteString") ||
    (/invalid header value/i.test(message) && /Bearer\b/i.test(message))
  );
}

export interface ClassifiedLocalProviderConfigurationFailure {
  code: typeof ModelErrorCode.ProviderNotConfigured;
  message: string;
  reason: typeof ModelFailureReason.ProviderNotConfigured;
  retryReason: typeof ModelRetryReason.AuthRefresh;
  retryable: false;
  statusCode?: number;
}

/**
 * 在 abort 判断之后分类本地凭据配置失败：runtime 归因错误优先，其次识别真实 SDK 的缺 Key 与
 * Header 编码错误；HTTP 401/403 保持上游鉴权归因，不改写为本地配置错误。
 */
export function classifyLocalProviderConfigurationFailure(
  error: unknown,
  statusCode: number | undefined,
): ClassifiedLocalProviderConfigurationFailure | undefined {
  const localError = findLocalProviderConfigurationError(error);
  if (localError) {
    return {
      code: ModelErrorCode.ProviderNotConfigured,
      message: localError.message,
      reason: ModelFailureReason.ProviderNotConfigured,
      retryReason: ModelRetryReason.AuthRefresh,
      retryable: false,
      statusCode,
    };
  }
  if (statusCode === 401 || statusCode === 403) return undefined;
  if (!findSdkLocalProviderConfigurationError(error)) return undefined;
  return {
    code: ModelErrorCode.ProviderNotConfigured,
    message: LOCAL_PROVIDER_CONFIGURATION_MESSAGE,
    reason: ModelFailureReason.ProviderNotConfigured,
    retryReason: ModelRetryReason.AuthRefresh,
    retryable: false,
    statusCode,
  };
}
