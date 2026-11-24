import {
  EXTENSION_LOG_BUFFER_LIMIT,
  truncateExtensionLogMessage,
  type ExtensionLogEntry,
  type ExtensionLogLevel,
} from "@tcode/shared/extension-host";
import type { ExtensionHostNetworkSettings } from "#src/extension-host/contract.js";

/**
 * 环境变量白名单：扩展进程运行第三方代码，不继承 Window Host 的环境
 * （避免暴露内部遥测凭据等配置）。白名单只在这里定义。
 */
export const EXTENSION_HOST_ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "TMPDIR",
  "TEMP",
  "TMP",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "SystemRoot",
  "windir",
  "APPDATA",
  "LOCALAPPDATA",
  "NODE_ENV",
] as const;

const PROXY_ENV_KEYS = ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"] as const;
const NO_PROXY_ENV_KEYS = ["NO_PROXY", "no_proxy"] as const;
const CA_ENV_KEYS = ["NODE_EXTRA_CA_CERTS"] as const;

function normalizeProxy(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

function normalizeNoProxy(value: string | undefined): string | undefined {
  const tokens = value
    ?.split(",")
    .map((token) => token.trim())
    .filter(Boolean);
  return tokens && tokens.length > 0 ? tokens.join(",") : undefined;
}

function setEnv(
  env: Record<string, string>,
  keys: readonly string[],
  value: string,
  platform: NodeJS.Platform,
): void {
  const seen = new Set<string>();
  for (const key of keys) {
    const identity = platform === "win32" ? key.toUpperCase() : key;
    if (seen.has(identity)) continue;
    seen.add(identity);
    env[key] = value;
  }
}

/** 构建扩展进程隔离环境变量：仅放行系统基础变量及设置页配置的网络出口。 */
export function buildExtensionHostEnv(
  source: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  network: ExtensionHostNetworkSettings = {},
): Record<string, string> {
  const env: Record<string, string> = {};
  const seen = new Set<string>();
  for (const key of EXTENSION_HOST_ENV_ALLOWLIST) {
    const identity = platform === "win32" ? key.toUpperCase() : key;
    if (seen.has(identity)) continue;
    const value = source[key];
    if (value === undefined) continue;
    seen.add(identity);
    env[key] = value;
  }
  const proxy = normalizeProxy(network.httpProxy);
  if (proxy) setEnv(env, PROXY_ENV_KEYS, proxy, platform);
  const noProxy = normalizeNoProxy(network.noProxy);
  if (noProxy) setEnv(env, NO_PROXY_ENV_KEYS, noProxy, platform);
  const caCertPath = network.caCertPath?.trim();
  if (caCertPath) setEnv(env, CA_ENV_KEYS, caCertPath, platform);
  env.TCODE_PROCESS_LABEL = "extension-host";
  return env;
}

/** 日志只记每项是否由设置页配置，不记地址与路径（代理地址可能带账号密码）。 */
export function describeNetworkSources(network: ExtensionHostNetworkSettings): string {
  const source = (configured: string | undefined) => (configured?.trim() ? "settings" : "none");
  return `proxy=${source(network.httpProxy)} noProxy=${source(network.noProxy)} ca=${source(network.caCertPath)}`;
}

/** 维护扩展进程日志的环形缓冲，并按事件循环成批推给已就绪的 Window Host。 */
export function createExtensionLogBuffer(onFlush: (entries: ExtensionLogEntry[]) => void) {
  const entries: ExtensionLogEntry[] = [];
  let seq = 0;
  let pending: ExtensionLogEntry[] = [];
  let flushScheduled = false;

  const flush = () => {
    flushScheduled = false;
    const batch = pending;
    pending = [];
    onFlush(batch);
  };

  return {
    append(level: ExtensionLogLevel, message: string, gen: number, pluginId?: string): void {
      seq += 1;
      const entry: ExtensionLogEntry = {
        seq,
        ts: Date.now(),
        level,
        gen,
        ...(pluginId ? { pluginId } : {}),
        message: truncateExtensionLogMessage(message),
      };
      entries.push(entry);
      if (entries.length > EXTENSION_LOG_BUFFER_LIMIT) entries.shift();
      pending.push(entry);
      if (!flushScheduled) {
        flushScheduled = true;
        setImmediate(flush);
      }
    },
    snapshot(sinceSeq?: number): { entries: ExtensionLogEntry[]; lastSeq: number } {
      const firstSeq = entries[0]?.seq ?? seq + 1;
      return {
        entries:
          sinceSeq === undefined
            ? [...entries]
            : entries.slice(Math.max(0, sinceSeq - firstSeq + 1)),
        lastSeq: seq,
      };
    },
  };
}
