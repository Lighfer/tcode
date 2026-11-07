import { createHash } from "node:crypto";
import { z } from "zod";
import { hubModelSettingsSchema, projectHubModelSettings } from "@tcode/shared/hub-model-settings";
import {
  ApiKeyAccessConfig,
  HUB_MANAGED_NO_KEY_PLACEHOLDER,
  ProviderApiConfig,
  ProviderConfig,
  ProviderConfigMap,
  ModelConfigRules,
  ModelConfig,
  type HubManagedProviderConfigSnapshot,
} from "@tcode/provider";
import {
  normalizeTCodeBuiltinEndpointOrigin,
  createTCodeBuiltinEndpointKey,
} from "./tcode-builtin-cache-paths.js";

const trimmed = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim() === value && !/\p{Cc}/u.test(value));
const modelConfigSchema = z
  .object({
    id: z.uuid(),
    name: trimmed(120),
    apiType: z.enum(["openai-chat-completions", "openai-responses", "anthropic-messages"]),
    baseUrl: z
      .string()
      .max(4096)
      .refine((value) => {
        try {
          const url = new URL(value);
          return (
            ["http:", "https:"].includes(url.protocol) &&
            !url.username &&
            !url.password &&
            !url.hash
          );
        } catch {
          return false;
        }
      }),
    apiKey: z.string().max(8192).nullable(),
    modelIds: z
      .array(trimmed(200))
      .min(1)
      .max(1000)
      .refine((ids) => new Set(ids).size === ids.length),
    defaultModelId: trimmed(200),
    modelSettings: z.record(trimmed(200), hubModelSettingsSchema).optional(),
  })
  .strict()
  .refine((value) => value.modelIds.includes(value.defaultModelId))
  .refine((value) =>
    Object.keys(value.modelSettings ?? {}).every((modelId) => value.modelIds.includes(modelId)),
  );

export const hubManagedReleaseSchema = z
  .object({
    instanceId: z.uuid(),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    presets: z
      .array(modelConfigSchema)
      .max(1000)
      .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
  })
  .strict();

export type HubManagedRelease = z.infer<typeof hubManagedReleaseSchema>;

export function decodeHubManagedRelease(input: unknown): HubManagedRelease {
  return hubManagedReleaseSchema.parse(input);
}

export const hubManagedFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    endpointOrigin: z.string(),
    models: hubManagedReleaseSchema.nullable(),
  })
  .strict()
  .refine((value) => {
    try {
      return normalizeTCodeBuiltinEndpointOrigin(value.endpointOrigin) === value.endpointOrigin;
    } catch {
      return false;
    }
  });

/** 身份不带 revision，改连接、名称或模型不改变既有会话绑定。 */
export function projectHubManagedRelease(
  endpoint: string,
  release: HubManagedRelease,
): HubManagedProviderConfigSnapshot {
  const endpointOrigin = normalizeTCodeBuiltinEndpointOrigin(endpoint);
  const endpointKey = createTCodeBuiltinEndpointKey(endpointOrigin);
  const providers = new ProviderConfigMap(
    release.presets.map((preset) => ({
      providerId: `hub:${endpointKey}:${release.instanceId}:${preset.id}`,
      providerName: preset.name,
      enabled: true,
      config: new ProviderConfig({
        group: "standard-personal",
        visibility: "visible",
        // 无 Key 的内网兼容接口仍需满足既有 Registry 的非空认证字段；此占位不代表凭据。
        access: new ApiKeyAccessConfig({ apiKey: preset.apiKey || HUB_MANAGED_NO_KEY_PLACEHOLDER }),
        api: new ProviderApiConfig({ type: preset.apiType, baseUrl: preset.baseUrl }),
        builtinModelIds: preset.modelIds,
      }),
    })),
  );
  const first = release.presets[0];
  return Object.freeze({
    revision: `hub:${endpointKey}:${release.instanceId}:${release.revision}:${createHash("sha256").update(JSON.stringify(release)).digest("hex")}`,
    providers,
    models: new ModelConfigRules(
      release.presets.flatMap((preset, index) =>
        Object.entries(preset.modelSettings ?? {}).map(([modelId, settings]) => ({
          type: "provider-model" as const,
          providerId: providers.keys()[index]!,
          modelId,
          config: ModelConfig.fromData(projectHubModelSettings(settings)),
        })),
      ),
    ),
    providerOrder: providers.keys(),
    ...(first
      ? {
          defaultModelSelection: {
            providerId: providers.keys()[0]!,
            modelId: first.defaultModelId,
          },
        }
      : {}),
  });
}

export function emptyHubManagedSnapshot(
  endpoint = "uninitialized",
): HubManagedProviderConfigSnapshot {
  return Object.freeze({
    revision: `hub-empty:${endpoint}`,
    providers: ProviderConfigMap.empty(),
    models: ModelConfigRules.empty(),
    providerOrder: [],
  });
}
