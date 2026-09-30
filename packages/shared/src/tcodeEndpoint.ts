import type { TCodeEnv } from "./env.js";

/**
 * 客户端默认访问的内网 Hub 地址：客户端配置、场景模板、插件市场、会话分享、
 * 内置模型目录与远程运行时资产都由它提供，与自动更新源同源。
 * 部署在其它地址时通过 TCODE_BASE_URL / TCODE_ENDPOINT_ORIGIN 覆盖。
 */
export const DEFAULT_TCODE_ENDPOINT_ORIGIN = "http://192.168.9.164:51234";

// 构建仅注入公开链接；Node 调用方仍可显式传 env，避免读取另一进程的配置。
declare const __TCODE_ENDPOINT_ENV__: Record<string, string | undefined> | undefined;
export function pickProductEndpointEnv(
  env: Record<string, string | undefined>,
): Record<string, string> {
  const keys = ["TCODE_BASE_URL", "TCODE_ENDPOINT_ORIGIN"];
  return Object.fromEntries(
    keys.flatMap((key) => (env[key]?.trim() ? [[key, env[key]!.trim()]] : [])),
  );
}
export function readProductEndpointEnv(): Record<string, string | undefined> {
  return {
    ...(typeof __TCODE_ENDPOINT_ENV__ === "undefined" ? {} : __TCODE_ENDPOINT_ENV__),
    ...pickProductEndpointEnv(typeof process === "undefined" ? {} : process.env),
  };
}

export interface TCodeEndpointUrls {
  origin: string;
  apiBaseUrl: string;
  webShareCallbackUrl: string;
}

export interface RuntimeTCodeEndpointEnv {
  [key: string]: string | undefined;
  TCODE_ENV?: string;
  TCODE_BASE_URL?: string;
  TCODE_ENDPOINT_ORIGIN?: string;
}

export interface RuntimeProductEndpointEnv extends RuntimeTCodeEndpointEnv {}

export interface RuntimeProductEndpointConfig {
  tcodeEnv: TCodeEnv;
  tcodeEndpointOrigin: string;
  tcodeEndpointUrls: TCodeEndpointUrls;
}

function readRuntimeEnvValue(
  env: Record<string, string | undefined>,
  key: string,
): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

export function normalizeTCodeEndpointOrigin(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("TCode endpoint origin is empty");
  }

  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("TCode endpoint origin must use http or https");
  }
  return parsed.origin;
}

export function resolveTCodeEndpointOrigin(options?: {
  env?: TCodeEnv;
  envBaseOrigin?: string | null;
  overrideOrigin?: string | null;
}): string {
  const origin = options?.overrideOrigin?.trim() || options?.envBaseOrigin?.trim();
  return origin ? normalizeTCodeEndpointOrigin(origin) : DEFAULT_TCODE_ENDPOINT_ORIGIN;
}

export function resolveRuntimeTCodeEnv(
  env: RuntimeTCodeEndpointEnv = readProductEndpointEnv(),
): TCodeEnv {
  // 产品身份仅用于既有展示与安装标识，不参与地址解析。
  return env.TCODE_ENV?.trim().toLowerCase() === "test" ? "test" : "production";
}

export function resolveRuntimeTCodeEndpointOrigin(
  env: RuntimeTCodeEndpointEnv = readProductEndpointEnv(),
  options?: { overrideOrigin?: string | null },
): string {
  return resolveTCodeEndpointOrigin({
    envBaseOrigin:
      readRuntimeEnvValue(env, "TCODE_BASE_URL") ??
      readRuntimeEnvValue(env, "TCODE_ENDPOINT_ORIGIN"),
    overrideOrigin: options?.overrideOrigin,
  });
}

export function buildRuntimeTCodeEndpointUrls(
  env: RuntimeTCodeEndpointEnv = readProductEndpointEnv(),
): TCodeEndpointUrls {
  return buildTCodeEndpointUrls(resolveRuntimeTCodeEndpointOrigin(env));
}

export function buildRuntimeTCodeApiUrl(
  env: RuntimeTCodeEndpointEnv = readProductEndpointEnv(),
  path: string,
): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${resolveRuntimeTCodeEndpointOrigin(env)}${normalizedPath}`;
}

export function resolveRuntimeProductEndpointConfig(
  env: RuntimeProductEndpointEnv = readProductEndpointEnv(),
): RuntimeProductEndpointConfig {
  const tcodeEnv = resolveRuntimeTCodeEnv(env);
  const tcodeEndpointOrigin = resolveRuntimeTCodeEndpointOrigin(env);

  return {
    tcodeEnv,
    tcodeEndpointOrigin,
    tcodeEndpointUrls: buildTCodeEndpointUrls(tcodeEndpointOrigin),
  };
}

export function buildTCodeEndpointUrls(origin: string): TCodeEndpointUrls {
  const normalizedOrigin = normalizeTCodeEndpointOrigin(origin);
  return {
    origin: normalizedOrigin,
    apiBaseUrl: `${normalizedOrigin}/api/v1`,
    webShareCallbackUrl: `${normalizedOrigin}/cn/share/callback`,
  };
}

export function rewriteTCodeEndpointUrl(input: string | URL, endpointOrigin: string): string | URL {
  const originalUrl = typeof input === "string" ? input : input.toString();
  let parsed: URL;
  try {
    parsed = new URL(originalUrl);
  } catch {
    return input;
  }
  const sourceOrigin = DEFAULT_TCODE_ENDPOINT_ORIGIN;
  if (parsed.origin !== sourceOrigin) {
    return input;
  }

  const targetOrigin = normalizeTCodeEndpointOrigin(endpointOrigin);
  if (targetOrigin === sourceOrigin) {
    return input;
  }

  const target = new URL(targetOrigin);
  target.pathname = parsed.pathname;
  target.search = parsed.search;
  target.hash = parsed.hash;
  return target.toString();
}
