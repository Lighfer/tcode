import { resolveRuntimeTCodeEndpointOrigin, TCODE_VERSION, type TCodeEnv } from "@tcode/shared";

declare const __TCODE_CDN_BASE_URL__: string | undefined;

export interface ResolveRemoteCdnOptions {
  env?: TCodeEnv;
  locale?: string;
  timeZone?: string;
  overrideBaseUrl?: string;
  version?: string;
  now?: Date;
}

function normalizeBaseUrl(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol))
    throw new Error("CDN URL must use http or https");
  return value.replace(/\/+$/, "");
}

export function resolveRemoteCdnBaseUrls(options: ResolveRemoteCdnOptions = {}): string[] {
  const override = options.overrideBaseUrl?.trim();
  if (override) return [normalizeBaseUrl(override)];
  // 未显式配置资产源时，远程运行时资产与其它服务同源，由内网 Hub 的 /zcode/electron/releases 提供。
  const baseUrl =
    process.env.TCODE_CDN_BASE_URL?.trim() ||
    (typeof __TCODE_CDN_BASE_URL__ === "undefined" ? "" : __TCODE_CDN_BASE_URL__) ||
    resolveRuntimeTCodeEndpointOrigin();
  return [
    `${normalizeBaseUrl(baseUrl)}/zcode/electron/releases/${options.version ?? TCODE_VERSION}`,
  ];
}
