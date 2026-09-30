import { isApiKeyAccess } from "@tcode/provider";
import type { LoginApiKeyTemplate } from "./LoginApiKeyForm.helpers.js";
import {
  discardPendingLoginProvider,
  errorDetail,
  loginProviderFailure,
  verifyLoginProvider,
  type LoginProviderVerifyDeps,
  type LoginProviderVerifyResult,
} from "./loginProviderVerify.js";

export interface ConnectLoginApiKeyProviderInput {
  readonly apiKey: string;
  readonly templateId: string | null;
  readonly previousProviderId: string | null;
}

export interface ConnectLoginApiKeyProviderDeps extends LoginProviderVerifyDeps {
  listTemplates: () => Promise<readonly LoginApiKeyTemplate[]>;
  createPersonalProvider: (input: {
    templateId: string;
    initialConfig: {
      access: { type: "api-key" | "zhipu-coding-plan-api-key"; apiKey: string };
    };
  }) => Promise<{ providerId: string }>;
  deletePersonalProvider: (providerId: string) => Promise<unknown>;
}

export type ConnectLoginApiKeyProviderResult =
  | { readonly status: "invalid"; readonly reason: "empty-key" | "missing-template" }
  | LoginProviderVerifyResult;

export async function connectLoginApiKeyProvider(
  input: ConnectLoginApiKeyProviderInput,
  deps: ConnectLoginApiKeyProviderDeps,
): Promise<ConnectLoginApiKeyProviderResult> {
  const apiKey = input.apiKey.trim();
  if (!apiKey) return { status: "invalid", reason: "empty-key" };

  const templates = (await deps.listTemplates()).filter((item) =>
    isApiKeyAccess(item.config.access),
  );
  const template = templates.find((item) => item.templateId === input.templateId);
  const access = template?.config.access;
  if (!template || !input.templateId || !isApiKeyAccess(access)) {
    return { status: "invalid", reason: "missing-template" };
  }

  const discardFailure = await discardPendingLoginProvider(
    input.previousProviderId,
    deps.deletePersonalProvider,
  );
  if (discardFailure) return discardFailure;

  let providerId: string;
  try {
    const created = await deps.createPersonalProvider({
      templateId: input.templateId,
      initialConfig: { access: { type: access.type, apiKey } },
    });
    providerId = created.providerId;
  } catch (error) {
    return loginProviderFailure(errorDetail(error), null);
  }

  return verifyLoginProvider(providerId, deps);
}
