import type { McpToolUiCsp } from "./contract.js";

export interface PluginPageNetworkSettings {
  pluginPageNetworkEnabled?: boolean;
  pluginPageNetworkAllowedDomains?: string[];
}
export interface PluginPageNetworkPolicy {
  readonly enabled: boolean;
  readonly allowedOrigins: readonly string[];
}

/** 允许列表只声明精确源地址，避免通配符或 URL 凭据扩大页面权限。 */
export function normalizePluginPageNetworkOrigin(raw: string): string | null {
  try {
    const value = raw.trim();
    const url = new URL(value);
    if (url.protocol === "ws:") url.protocol = "http:";
    else if (url.protocol === "wss:") url.protocol = "https:";
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !url.hostname ||
      url.hostname.includes("*") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      value.includes("?") ||
      value.includes("#")
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function resolvePluginPageNetworkPolicy(
  settings: PluginPageNetworkSettings,
): PluginPageNetworkPolicy {
  const allowedOrigins = [
    ...new Set(
      (settings.pluginPageNetworkAllowedDomains ?? [])
        .map(normalizePluginPageNetworkOrigin)
        .filter((origin): origin is string => origin !== null),
    ),
  ];
  return {
    enabled: settings.pluginPageNetworkEnabled === true && allowedOrigins.length > 0,
    allowedOrigins,
  };
}

export function isPluginPageRequestAllowed(raw: string, policy: PluginPageNetworkPolicy): boolean {
  if (!policy.enabled) return false;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return false;
    if (url.protocol === "wss:") url.protocol = "https:";
    else if (url.protocol === "ws:") url.protocol = "http:";
    else if (!["http:", "https:"].includes(url.protocol)) return false;
    return policy.allowedOrigins.includes(url.origin);
  } catch {
    return false;
  }
}

/** CSP 是资源声明与个人允许列表的交集；不会替资源新增来源。 */
export function filterPluginPageCsp(
  csp: McpToolUiCsp | undefined,
  policy: PluginPageNetworkPolicy,
): McpToolUiCsp {
  const filter = (origins?: string[]) =>
    (origins ?? []).filter((origin) => isPluginPageRequestAllowed(origin, policy));
  return {
    resourceDomains: filter(csp?.resourceDomains),
    connectDomains: filter(csp?.connectDomains),
    frameDomains: filter(csp?.frameDomains),
    baseUriDomains: filter(csp?.baseUriDomains),
  };
}

/** 浏览器局域网权限是页面网络能力的派生许可，最终 URL 仍由请求守卫逐次判断。 */
export function hasPluginPageNetworkSources(
  csp: McpToolUiCsp | undefined,
  policy: PluginPageNetworkPolicy,
): boolean {
  const effective = filterPluginPageCsp(csp, policy);
  return Boolean(
    effective.resourceDomains?.length ||
    effective.connectDomains?.length ||
    effective.frameDomains?.length,
  );
}
