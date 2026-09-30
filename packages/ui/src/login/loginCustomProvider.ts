import {
  discardPendingLoginProvider,
  errorDetail,
  loginProviderFailure,
  verifyLoginProvider,
  type LoginProviderFailure,
  type LoginProviderVerifyDeps,
  type LoginProviderVerifyResult,
} from "./loginProviderVerify.js";

/** 无需鉴权的接口会忽略 Key，但完整的 api-key 访问配置要求 Key 非空，所以留空时写入占位值。 */
export const LOGIN_CUSTOM_API_KEY_PLACEHOLDER = "sk-no-key-required";

const CUSTOM_API_TYPE = "openai-chat-completions";

export type LoginCustomBaseUrlFailure = "empty-base-url" | "invalid-base-url";

export type ParseLoginCustomBaseUrlResult =
  | { readonly ok: true; readonly baseUrl: string }
  | { readonly ok: false; readonly reason: LoginCustomBaseUrlFailure };

interface LoginCustomProviderProvisionDeps {
  createPersonalProvider: (input: {
    providerName: string;
    initialConfig: {
      api: { type: typeof CUSTOM_API_TYPE; baseUrl: string };
      access: { type: "api-key"; apiKey: string };
    };
  }) => Promise<{ providerId: string }>;
  deletePersonalProvider: (providerId: string) => Promise<unknown>;
  addPersonalModel: (
    providerId: string,
    modelId: string,
    config: Readonly<Record<string, never>>,
    useRecommendedConfig: boolean,
  ) => Promise<unknown>;
  listRemoteProviderModels: (
    providerId: string,
  ) => Promise<{ readonly modelIds: readonly string[] }>;
}

export interface LoginCustomProviderDeps
  extends LoginCustomProviderProvisionDeps, LoginProviderVerifyDeps {}

interface LoginCustomProviderEndpointInput {
  readonly providerName: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly previousProviderId: string | null;
}

export interface ConnectLoginCustomProviderInput extends LoginCustomProviderEndpointInput {
  readonly modelId: string;
}

export type ConnectLoginCustomProviderResult =
  | {
      readonly status: "invalid";
      readonly reason: LoginCustomBaseUrlFailure | "empty-model";
    }
  | LoginProviderVerifyResult;

export type FetchLoginCustomProviderModelsResult =
  | { readonly status: "invalid"; readonly reason: LoginCustomBaseUrlFailure }
  | {
      readonly status: "listed";
      readonly providerId: string;
      readonly modelIds: readonly string[];
    }
  | { readonly status: "failed"; readonly providerId: string | null; readonly detail: string };

/** 只去掉首尾空白和末尾斜杠，不自动补 `/v1`：接口前缀由用户写全。 */
export function parseLoginCustomBaseUrl(raw: string): ParseLoginCustomBaseUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty-base-url" };
  try {
    const { protocol } = new URL(trimmed);
    if (protocol !== "http:" && protocol !== "https:") {
      return { ok: false, reason: "invalid-base-url" };
    }
  } catch {
    return { ok: false, reason: "invalid-base-url" };
  }
  return { ok: true, baseUrl: trimmed.replace(/\/+$/, "") };
}

/** 先清掉上一条待定供应商，再创建承载接口地址与 Key 的新供应商。 */
async function createPendingCustomProvider(
  input: LoginCustomProviderEndpointInput,
  deps: Pick<LoginCustomProviderProvisionDeps, "createPersonalProvider" | "deletePersonalProvider">,
): Promise<{ readonly providerId: string } | LoginProviderFailure> {
  const discardFailure = await discardPendingLoginProvider(
    input.previousProviderId,
    deps.deletePersonalProvider,
  );
  if (discardFailure) return discardFailure;
  try {
    return await deps.createPersonalProvider({
      providerName: input.providerName,
      initialConfig: {
        api: { type: CUSTOM_API_TYPE, baseUrl: input.baseUrl },
        access: {
          type: "api-key",
          apiKey: input.apiKey.trim() || LOGIN_CUSTOM_API_KEY_PLACEHOLDER,
        },
      },
    });
  } catch (error) {
    return loginProviderFailure(errorDetail(error), null);
  }
}

export async function connectLoginCustomProvider(
  input: ConnectLoginCustomProviderInput,
  deps: LoginCustomProviderDeps,
): Promise<ConnectLoginCustomProviderResult> {
  const parsed = parseLoginCustomBaseUrl(input.baseUrl);
  if (!parsed.ok) return { status: "invalid", reason: parsed.reason };
  const modelId = input.modelId.trim();
  if (!modelId) return { status: "invalid", reason: "empty-model" };

  const pending = await createPendingCustomProvider({ ...input, baseUrl: parsed.baseUrl }, deps);
  if ("status" in pending) return pending;

  try {
    await deps.addPersonalModel(pending.providerId, modelId, {}, true);
  } catch (error) {
    return loginProviderFailure(errorDetail(error), pending.providerId);
  }
  return verifyLoginProvider(pending.providerId, deps);
}

export async function fetchLoginCustomProviderModels(
  input: LoginCustomProviderEndpointInput,
  deps: Omit<LoginCustomProviderProvisionDeps, "addPersonalModel">,
): Promise<FetchLoginCustomProviderModelsResult> {
  const parsed = parseLoginCustomBaseUrl(input.baseUrl);
  if (!parsed.ok) return { status: "invalid", reason: parsed.reason };

  const pending = await createPendingCustomProvider({ ...input, baseUrl: parsed.baseUrl }, deps);
  if ("status" in pending) {
    return { status: "failed", providerId: pending.providerId, detail: pending.detail };
  }

  try {
    const { modelIds } = await deps.listRemoteProviderModels(pending.providerId);
    return { status: "listed", providerId: pending.providerId, modelIds };
  } catch (error) {
    return { status: "failed", providerId: pending.providerId, detail: errorDetail(error) };
  }
}
