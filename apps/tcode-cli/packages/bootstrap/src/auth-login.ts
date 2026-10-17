import { createSharedTCodeCredentialStore, SHARED_TCODE_CREDENTIAL_KEYS } from "@tcode/adapters";
import type { EnvRecord } from "@tcode/adapters/model";
import type { SharedTCodeCredentialStore } from "@tcode/adapters";

export type CodingPlanProviderId = "bigmodel" | "zai";

const OFFICIAL_LOGIN_UNSUPPORTED =
  "Official Z.ai / BigModel login is no longer supported. Configure a generic API-key provider instead.";

export interface LoginTCodeCliOptions {
  providerId?: CodingPlanProviderId;
  abortSignal?: AbortSignal;
  baseUrl?: string;
  credentialStore?: SharedTCodeCredentialStore;
  env?: EnvRecord;
  noBrowser?: boolean;
  now?: () => number;
  onAuthorizeUrl?: (data: { authorize_url: string }) => void | Promise<void>;
  onBrowserOpen?: (result: { opened: boolean; reason?: string }) => void | Promise<void>;
  onPollStatus?: (data: unknown) => void | Promise<void>;
  openBrowser?: (url: string) => Promise<{ opened: boolean; reason?: string }>;
  pollToken?: string;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  personalProviderConfigPath?: string;
}

export interface LoginTCodeCliResult {
  browser?: { opened: boolean; reason?: string };
  configPath: string;
  credentialsPath: string;
  model: string;
  providerId: CodingPlanProviderId;
  user: { user_id: string; email?: string; name?: string; avatar?: string };
}

export type LoginBigmodelCodingPlanOptions = Omit<LoginTCodeCliOptions, "providerId">;
export type LoginBigmodelCodingPlanResult = LoginTCodeCliResult & { providerId: "bigmodel" };

export interface ConfigureCodingPlanApiKeyOptions {
  apiKey: string;
  credentialStore?: SharedTCodeCredentialStore;
  env?: EnvRecord;
  personalProviderConfigPath?: string;
  providerId: CodingPlanProviderId;
}

export interface ConfigureCodingPlanApiKeyResult {
  configPath: string;
  model: string;
  providerId: CodingPlanProviderId;
}

export interface LogoutTCodeCliOptions {
  credentialStore?: SharedTCodeCredentialStore;
  env?: EnvRecord;
}

export interface LogoutTCodeCliResult {
  credentialsPath: string;
}

export async function hasConfiguredStandaloneCodingPlan(
  _options: {
    credentialStore?: SharedTCodeCredentialStore;
    env?: EnvRecord;
  } = {},
): Promise<boolean> {
  return false;
}

export class TCodeCliLoginError extends Error {
  readonly code:
    | "auth_failed"
    | "auth_timeout"
    | "config_update_failed"
    | "credential_write_failed"
    | "unsupported";

  constructor(
    code: TCodeCliLoginError["code"],
    message: string,
    options: { cause?: unknown } = {},
  ) {
    super(message, options);
    this.name = "TCodeCliLoginError";
    this.code = code;
  }
}

export async function loginTCodeCli(
  _options: LoginTCodeCliOptions = {},
): Promise<LoginTCodeCliResult> {
  throw new TCodeCliLoginError("unsupported", OFFICIAL_LOGIN_UNSUPPORTED);
}

export async function loginBigmodelCodingPlan(
  _options: LoginBigmodelCodingPlanOptions = {},
): Promise<LoginBigmodelCodingPlanResult> {
  throw new TCodeCliLoginError("unsupported", OFFICIAL_LOGIN_UNSUPPORTED);
}

export async function configureCodingPlanApiKey(
  _options: ConfigureCodingPlanApiKeyOptions,
): Promise<ConfigureCodingPlanApiKeyResult> {
  throw new TCodeCliLoginError("unsupported", OFFICIAL_LOGIN_UNSUPPORTED);
}

export async function logoutTCodeCli(
  options: LogoutTCodeCliOptions = {},
): Promise<LogoutTCodeCliResult> {
  const credentialStore =
    options.credentialStore ?? createSharedTCodeCredentialStore({ env: options.env });
  const keys = Object.values(SHARED_TCODE_CREDENTIAL_KEYS);
  const current = await credentialStore.loadMany(keys);
  await credentialStore.deleteIfValues(
    Object.fromEntries(
      Object.entries(current).flatMap(([key, value]) => (value === null ? [] : [[key, value]])),
    ),
  );
  return {
    credentialsPath: credentialStore.filePath,
  };
}
