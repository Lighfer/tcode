import type { AppSettings } from "@tcode/shared";
import { isApiKeyAccess } from "@tcode/provider";
import type { ModelSelectionView, ProviderSettingsView } from "@tcode/services";
import { encodeCustomModelValue } from "@/lib/tcodeCustomModelValue.js";

export type LoginApiKeyTemplate = ProviderSettingsView["providerTemplates"][number];

/** 供应商下拉里「自定义（OpenAI 兼容）」项的取值；不会与任何模板 ID 冲突。 */
export const LOGIN_CUSTOM_TEMPLATE_VALUE = "__custom__";

export function listLoginApiKeyTemplates(
  templates: readonly LoginApiKeyTemplate[] | null | undefined,
): LoginApiKeyTemplate[] {
  return (templates ?? []).filter((template) => isApiKeyAccess(template.config.access));
}

export function resolveLoginApiKeyDefaultTemplateId(
  templates: readonly LoginApiKeyTemplate[],
): string | null {
  return templates[0]?.templateId ?? null;
}

export function buildLoginApiKeySkipSettings(
  now: number,
): Pick<AppSettings, "providerFamilyDomainUpdatedAt" | "providerFamilyDomainMigrated"> {
  return {
    providerFamilyDomainUpdatedAt: now,
    providerFamilyDomainMigrated: true,
  };
}

export function shouldShowLoginApiKeyLink(
  apiKeyValue: string,
  apiKeyUrl: string | undefined,
): boolean {
  return Boolean(apiKeyUrl) && apiKeyValue.trim().length === 0;
}

export function resolveLoginApiKeyProbeModelId(
  view: ModelSelectionView,
  providerId: string,
): string | null {
  return (
    view.providers.find((provider) => provider.providerId === providerId)?.models[0]?.modelId ??
    null
  );
}

export function buildLoginApiKeyDefaultModelPreferenceFromSelection(
  view: ModelSelectionView,
  providerId: string,
): string | null {
  const firstModel = resolveLoginApiKeyProbeModelId(view, providerId);
  return firstModel ? encodeCustomModelValue(providerId, firstModel) : null;
}
