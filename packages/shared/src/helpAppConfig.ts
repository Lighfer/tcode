import { z } from "zod";
import { buildTCodeEndpointUrls } from "./tcodeEndpoint.js";
import { getCommunityUrlFromConfigs } from "./remoteAppConfig.js";

const communityUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  });
const helpConfigSchema = z.object({
  community_urls: z
    .object({
      "zh-CN": communityUrl.optional().catch(undefined),
      "en-US": communityUrl.optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
});
const envelopeSchema = z.object({
  code: z.literal(0),
  data: z.object({ configs: z.object({ feedbackUrl: helpConfigSchema.nullish() }) }),
});
export type HelpAppConfig = z.infer<typeof helpConfigSchema>;

export function buildHelpAppConfigUrl(
  endpoint: string,
  version: string,
  platform?: string,
): string {
  const url = new URL("/api/v1/client/configs", buildTCodeEndpointUrls(endpoint).origin);
  url.searchParams.set("app_version", version);
  if (platform) url.searchParams.set("platform", platform);
  return url.toString();
}

export function resolveHelpAppConfig(remote: unknown, local: unknown): HelpAppConfig {
  const remoteConfig = helpConfigSchema.safeParse(remote).data;
  const localConfig = helpConfigSchema.safeParse(local).data;
  return {
    community_urls: {
      "zh-CN": getCommunityUrlFromConfigs(remoteConfig, localConfig, "zh-CN"),
      "en-US": getCommunityUrlFromConfigs(remoteConfig, localConfig, "en-US"),
    },
  };
}

/** 公开帮助配置仅做内存缓存，不共享带用户鉴权的灰度响应。 */
export function createHelpAppConfigReader(options: {
  fetchImpl: typeof fetch;
  now?: () => number;
}) {
  const entries = new Map<
    string,
    { expiresAt: number; value?: HelpAppConfig; pending?: Promise<HelpAppConfig> }
  >();
  const now = options.now ?? Date.now;
  return async (url: string, headers?: RequestInit["headers"]): Promise<HelpAppConfig> => {
    for (const [entryKey, entry] of entries) {
      if (!entry.pending && !entry.value && entry.expiresAt <= now()) entries.delete(entryKey);
    }
    const key = JSON.stringify([url, new Headers(headers).get("authorization")]);
    const cached = entries.get(key);
    if (cached?.pending) return structuredClone(await cached.pending);
    if (cached?.value && cached.expiresAt > now()) return structuredClone(cached.value);
    const entry: { expiresAt: number; value?: HelpAppConfig; pending?: Promise<HelpAppConfig> } =
      cached ?? { expiresAt: 0 };
    entries.set(key, entry);
    entry.pending = (async () => {
      try {
        const response = await options.fetchImpl(url, {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          headers,
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new Error(`Help config HTTP ${response.status}`);
        const value = envelopeSchema.parse(await response.json()).data.configs.feedbackUrl ?? {};
        entry.value = value;
        entry.expiresAt = now() + 60 * 60 * 1000;
        return value;
      } catch (error) {
        // 故障裁决须包含在共用Promise内，才能让同时等待的调用都得到同一LKG。
        if (entry.value) {
          entry.expiresAt = now() + 30_000;
          return entry.value;
        }
        entries.delete(key);
        throw error;
      }
    })();
    try {
      return structuredClone(await entry.pending);
    } finally {
      entry.pending = undefined;
    }
  };
}
