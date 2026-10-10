export const TCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV = "TCODE_BUILTIN_PROVIDER_CONFIG_FILE";
export const TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV =
  "TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE";
export const TCODE_PERSONAL_PROVIDER_CONFIG_FILE_ENV = "TCODE_PERSONAL_PROVIDER_CONFIG_FILE";
export const PERSONAL_PROVIDER_CONFIG_FILE_NAME = "provider_config.json";
export const TCODE_HUB_MANAGED_PROVIDER_CONFIG_FILE_ENV = "TCODE_HUB_MANAGED_PROVIDER_CONFIG_FILE";
export const HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME = "hub-managed-models.json";

export interface NodeProviderRuntimePaths {
  readonly tcodeBuiltinFilePath: string;
  readonly tcodeBuiltinBundledFilePath?: string;
  readonly personalFilePath: string;
  readonly hubManagedFilePath?: string;
}

export function createNodeProviderRuntimePathEnv(
  paths: NodeProviderRuntimePaths,
): Record<string, string> {
  return {
    [TCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV]: paths.tcodeBuiltinFilePath,
    [TCODE_PERSONAL_PROVIDER_CONFIG_FILE_ENV]: paths.personalFilePath,
    ...(paths.tcodeBuiltinBundledFilePath
      ? { [TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV]: paths.tcodeBuiltinBundledFilePath }
      : {}),
    ...(paths.hubManagedFilePath
      ? { [TCODE_HUB_MANAGED_PROVIDER_CONFIG_FILE_ENV]: paths.hubManagedFilePath }
      : {}),
  };
}

export function resolveNodeProviderRuntimePaths(
  env: Readonly<Record<string, string | undefined>>,
): NodeProviderRuntimePaths | null {
  const tcodeBuiltinFilePath = env[TCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV]?.trim();
  const personalFilePath = env[TCODE_PERSONAL_PROVIDER_CONFIG_FILE_ENV]?.trim();
  const tcodeBuiltinBundledFilePath = env[TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV]?.trim();
  const hubManagedFilePath = env[TCODE_HUB_MANAGED_PROVIDER_CONFIG_FILE_ENV]?.trim();
  if (!tcodeBuiltinFilePath && !personalFilePath) return null;
  if (!tcodeBuiltinFilePath || !personalFilePath) {
    throw new Error("TCode Built-in 与 Personal Provider Config 路径必须同时提供");
  }
  return Object.freeze({
    tcodeBuiltinFilePath,
    personalFilePath,
    ...(tcodeBuiltinBundledFilePath ? { tcodeBuiltinBundledFilePath } : {}),
    ...(hubManagedFilePath ? { hubManagedFilePath } : {}),
  });
}
