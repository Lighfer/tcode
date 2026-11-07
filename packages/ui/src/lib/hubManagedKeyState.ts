import { HUB_MANAGED_NO_KEY_PLACEHOLDER } from "@tcode/provider";

/** Hub 受管供应商的访问密钥来源：个人密钥、Hub 提供的密钥，或 Hub 没有配置密钥。 */
export type HubManagedKeyState = "personal" | "shared" | "missing";

/**
 * 判断设置页应如实显示哪一种密钥状态。
 * 个人密钥优先；否则看生效配置里的密钥：空值或固定占位值说明 Hub 没有配置密钥，
 * 此时请求带的是占位值，不能显示成“正在使用 Hub 提供的访问密钥”。
 */
export function resolveHubManagedKeyState(params: {
  personalKeyConfigured: boolean;
  effectiveApiKey: string;
}): HubManagedKeyState {
  if (params.personalKeyConfigured) return "personal";

  const apiKey = params.effectiveApiKey.trim();
  return apiKey === "" || apiKey === HUB_MANAGED_NO_KEY_PLACEHOLDER ? "missing" : "shared";
}
