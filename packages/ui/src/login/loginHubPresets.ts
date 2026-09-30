import type {
  HubProviderApiType,
  HubProviderPreset,
  HubProviderPresetsResult,
  HubProviderPresetsUnavailableReason,
} from "@tcode/services";
import { LOGIN_CUSTOM_API_KEY_PLACEHOLDER } from "./loginCustomProvider.js";
import {
  errorDetail,
  loginProviderFailure,
  verifyLoginProvider,
  type LoginProviderVerifyDeps,
  type LoginProviderVerifyResult,
} from "./loginProviderVerify.js";

interface LoginHubPresetsDeps extends LoginProviderVerifyDeps {
  /** 本机已有的供应商数量（排除遗留的官方账号供应商）。 */
  countProviders: () => Promise<number>;
  fetchPresets: () => Promise<HubProviderPresetsResult>;
  createPersonalProvider: (input: {
    providerName: string;
    initialConfig: {
      api: { type: HubProviderApiType; baseUrl: string };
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
  /** 回滚时某个供应商删不掉：不中断其余删除，只交给调用方记录。 */
  reportRollbackFailure: (providerId: string, error: unknown) => void;
}

type LoginHubPresetsResult =
  | { readonly status: "skipped"; readonly reason: "has-provider" | "no-presets" }
  | Extract<HubProviderPresetsResult, { status: "unavailable" }>
  | { readonly status: "provision-failed"; readonly detail: string }
  | LoginProviderVerifyResult;

export interface LoginHubPresetsReason {
  readonly id: string;
  readonly values?: Readonly<Record<string, string>>;
}

/** 默认模型排在第一位：供应商的第一个模型既是探测对象，也是默认模型偏好。 */
function orderModelIds(preset: HubProviderPreset): string[] {
  return [preset.defaultModelId, ...preset.modelIds.filter((id) => id !== preset.defaultModelId)];
}

async function provisionPresets(
  presets: readonly HubProviderPreset[],
  deps: LoginHubPresetsDeps,
  created: string[],
): Promise<void> {
  for (const preset of presets) {
    const { providerId } = await deps.createPersonalProvider({
      providerName: preset.name,
      initialConfig: {
        api: { type: preset.apiType, baseUrl: preset.baseUrl },
        access: { type: "api-key", apiKey: preset.apiKey ?? LOGIN_CUSTOM_API_KEY_PLACEHOLDER },
      },
    });
    created.push(providerId);
    for (const modelId of orderModelIds(preset)) {
      await deps.addPersonalModel(providerId, modelId, {}, true);
    }
  }
}

async function rollbackProviders(created: readonly string[], deps: LoginHubPresetsDeps) {
  for (const providerId of created) {
    try {
      await deps.deletePersonalProvider(providerId);
    } catch (error) {
      deps.reportRollbackFailure(providerId, error);
    }
  }
}

/** 探测过程中的任何异常都按探测失败处理，保证随后一定会回滚。 */
async function verifyPrimaryProvider(
  providerId: string,
  deps: LoginHubPresetsDeps,
): Promise<LoginProviderVerifyResult> {
  try {
    return await verifyLoginProvider(providerId, deps);
  } catch (error) {
    return loginProviderFailure(errorDetail(error), providerId);
  }
}

/**
 * 本机没有供应商且 Hub 登记了推荐配置时，按配置创建全部供应商并只探测第一项。
 * 创建、添加模型或探测任一步失败都会删除本轮创建的全部供应商，使界面回到手动表单时不留残余。
 */
export async function runLoginHubPresets(
  deps: LoginHubPresetsDeps,
): Promise<LoginHubPresetsResult> {
  if ((await deps.countProviders()) > 0) return { status: "skipped", reason: "has-provider" };

  const fetched = await deps.fetchPresets();
  if (fetched.status === "empty") return { status: "skipped", reason: "no-presets" };
  if (fetched.status === "unavailable") return fetched;

  const created: string[] = [];
  try {
    await provisionPresets(fetched.presets, deps, created);
  } catch (error) {
    await rollbackProviders(created, deps);
    return { status: "provision-failed", detail: errorDetail(error) };
  }

  // `ready` 至少含一项，创建全部成功后 created 不会为空。
  const verified = await verifyPrimaryProvider(created[0]!, deps);
  if (verified.status === "saved") return verified;

  await rollbackProviders(created, deps);
  return { ...verified, providerId: null };
}

/** 自动配置失败时供应商已经回滚，文案要指向 Hub 登记的内容，不能沿用手动流程里「到设置里改」的提示。 */
const PROBE_FAILURE_MESSAGE_ID = {
  auth: "login.hubPresets.reason.auth",
  endpoint: "login.hubPresets.reason.endpoint",
  model: "login.hubPresets.reason.model",
} as const;

const UNAVAILABLE_REASON: Readonly<
  Record<HubProviderPresetsUnavailableReason, (detail: string) => LoginHubPresetsReason>
> = {
  timeout: () => ({ id: "login.hubPresets.reason.timeout" }),
  network: () => ({ id: "login.hubPresets.reason.network" }),
  "http-error": (detail) => ({ id: "login.hubPresets.reason.httpError", values: { detail } }),
  "invalid-response": () => ({ id: "login.hubPresets.reason.invalidResponse" }),
};

/** 把结果转成回到手动表单时展示的原因；成功和静默跳过不需要提示。 */
export function describeLoginHubPresetsOutcome(
  result: LoginHubPresetsResult,
): LoginHubPresetsReason | null {
  switch (result.status) {
    case "saved":
    case "skipped":
      return null;
    case "unavailable":
      return UNAVAILABLE_REASON[result.reason](result.detail);
    case "provision-failed":
      return { id: "login.hubPresets.reason.provision", values: { detail: result.detail } };
    case "failed":
      if (result.kind !== "other") return { id: PROBE_FAILURE_MESSAGE_ID[result.kind] };
      return result.detail
        ? { id: "login.hubPresets.reason.other", values: { reason: result.detail } }
        : { id: "login.hubPresets.reason.unknown" };
  }
}
