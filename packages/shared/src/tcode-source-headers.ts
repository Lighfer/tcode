import { DEFAULT_TCODE_ENDPOINT_ORIGIN } from "./tcodeEndpoint.js";

export const TCODE_SOURCE_HEADERS = {
  "User-Agent": "TCode/unknown",
  "HTTP-Referer": DEFAULT_TCODE_ENDPOINT_ORIGIN,
  "X-Title": "TCode@electron",
} as const;

export interface BuildTCodeSourceHeadersFromContextOptions {
  appVersion?: string;
  arch?: string;
  clientLanguage?: string;
  clientTimezone?: string;
  deviceMid?: string;
  endpointOrigin?: string;
  osVersion?: string;
  platform?: string;
  releaseChannel?: string;
  sourceTitle?: string;
}

export function normalizeTCodeSourceHeaderValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || !/^[\x20-\x7e]+$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

/** 模型出口仅加入产品身份；自定义与 SDK 标识作为后缀，旧版本标识不能覆盖当前版本。 */
export function buildTCodeProductUserAgent(appVersion: string, existing?: string | null): string {
  const version = normalizeTCodeSourceHeaderValue(appVersion) ?? "unknown";
  const suffix = existing?.replace(/\bTCode\/[^\s]+\s*/giu, "").trim();
  return suffix ? `TCode/${version} ${suffix}` : `TCode/${version}`;
}

export function buildTCodeSourceHeadersFromContext(
  options: BuildTCodeSourceHeadersFromContextOptions = {},
): Record<string, string> {
  const appVersion = normalizeTCodeSourceHeaderValue(options.appVersion);
  const arch = normalizeTCodeSourceHeaderValue(options.arch);
  const clientLanguage = normalizeTCodeSourceHeaderValue(options.clientLanguage) ?? "unknown";
  const clientTimezone = normalizeTCodeSourceHeaderValue(options.clientTimezone) ?? "unknown";
  const deviceMid = normalizeTCodeSourceHeaderValue(options.deviceMid);
  const endpointOrigin =
    normalizeTCodeSourceHeaderValue(options.endpointOrigin) ?? DEFAULT_TCODE_ENDPOINT_ORIGIN;
  const osVersion = normalizeTCodeSourceHeaderValue(options.osVersion);
  const platform = normalizeTCodeSourceHeaderValue(options.platform);
  const releaseChannel = normalizeTCodeSourceHeaderValue(options.releaseChannel);
  const sourceTitle = normalizeTCodeSourceHeaderValue(options.sourceTitle) ?? "electron";

  return {
    ...TCODE_SOURCE_HEADERS,
    "HTTP-Referer": endpointOrigin,
    "User-Agent": `TCode/${appVersion ?? "unknown"}`,
    ...(appVersion ? { "X-TCode-App-Version": appVersion } : {}),
    "X-Title": `TCode@${sourceTitle}`,
    ...(platform && arch ? { "X-Platform": `${platform}-${arch}` } : {}),
    ...(releaseChannel ? { "X-Release-Channel": releaseChannel } : {}),
    "X-Client-Language": clientLanguage,
    "X-Client-Timezone": clientTimezone,
    ...(platform ? { "X-Os-Category": normalizeOsCategory(platform) } : {}),
    ...(osVersion ? { "X-Os-Version": osVersion } : {}),
    ...(deviceMid ? { "X-Device-Mid": deviceMid } : {}),
  };
}

function normalizeOsCategory(platform: string): string {
  switch (platform) {
    case "darwin":
      return "macos";
    case "win32":
      return "windows";
    default:
      return "linux";
  }
}
