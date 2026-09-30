import {
  classifyModelConnectivityFailure,
  type ModelConnectivityFailureKind,
} from "../lib/modelConnectivityFailure.js";

const CONNECTIVITY_PROBE_UNAVAILABLE = "未装配模型连通性测试能力";

export interface LoginProviderProbeResult {
  readonly success: boolean;
  readonly error?: {
    readonly message: string;
    readonly code?: string;
  };
}

/** 供应商创建之后的验证依赖：取首个模型、准备探测目录、发起连通性探测。 */
export interface LoginProviderVerifyDeps {
  readModelId: (providerId: string) => Promise<string | null>;
  ensureConversationWorkspace: () => Promise<{ path: string }>;
  testModelConnectivity: (input: {
    workspacePath: string;
    providerId: string;
    modelId: string;
  }) => Promise<LoginProviderProbeResult>;
}

export interface LoginProviderFailure {
  readonly status: "failed";
  readonly kind: ModelConnectivityFailureKind;
  readonly providerId: string | null;
  readonly detail: string;
}

export type LoginProviderVerifyResult =
  | { readonly status: "saved"; readonly providerId: string; readonly modelId: string }
  | LoginProviderFailure;

export function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function loginProviderFailure(
  detail: string,
  providerId: string | null,
  kind: ModelConnectivityFailureKind = "other",
): LoginProviderFailure {
  return { status: "failed", kind, providerId, detail };
}

/** 同一轮欢迎页只保留一个待定供应商；删除失败时保留上一条记录，由调用方中止后续创建。 */
export async function discardPendingLoginProvider(
  previousProviderId: string | null,
  deletePersonalProvider: (providerId: string) => Promise<unknown>,
): Promise<LoginProviderFailure | null> {
  if (!previousProviderId) return null;
  try {
    await deletePersonalProvider(previousProviderId);
    return null;
  } catch (error) {
    return loginProviderFailure(errorDetail(error), previousProviderId);
  }
}

function failureKind(result: LoginProviderProbeResult): ModelConnectivityFailureKind {
  if (result.error?.code === "model-unavailable") return "model";
  return classifyModelConnectivityFailure(result.error?.message ?? "");
}

/** 取首个模型做一次连通性探测。当前环境没有探测能力时视为通过，不把缺能力当成 Key 错误。 */
export async function verifyLoginProvider(
  providerId: string,
  deps: LoginProviderVerifyDeps,
): Promise<LoginProviderVerifyResult> {
  const modelId = await deps.readModelId(providerId);
  if (!modelId) return loginProviderFailure("", providerId, "model");

  let workspacePath: string;
  try {
    workspacePath = (await deps.ensureConversationWorkspace()).path;
  } catch (error) {
    return loginProviderFailure(errorDetail(error), providerId);
  }

  try {
    const result = await deps.testModelConnectivity({ workspacePath, providerId, modelId });
    if (result.success) return { status: "saved", providerId, modelId };
    const detail = result.error?.message ?? "";
    if (detail.includes(CONNECTIVITY_PROBE_UNAVAILABLE)) {
      return { status: "saved", providerId, modelId };
    }
    return loginProviderFailure(detail, providerId, failureKind(result));
  } catch (error) {
    const detail = errorDetail(error);
    if (detail.includes(CONNECTIVITY_PROBE_UNAVAILABLE)) {
      return { status: "saved", providerId, modelId };
    }
    return loginProviderFailure(detail, providerId, classifyModelConnectivityFailure(detail));
  }
}
