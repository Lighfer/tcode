import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const MEGABYTE = 1024 * 1024;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MIN_SHARE_TTL_FLOOR_MS = HOUR_MS;
const MAX_SHARE_TTL_CEIL_MS = 30 * DAY_MS;

/** 会话分享的服务端上限，随 capabilities 一并告知客户端。 */
export interface ShareLimits {
  ttlMs: number;
  minTtlMs: number;
  maxTtlMs: number;
  maxRows: number;
  maxPayloadBytes: number;
  maxArtifactCount: number;
  maxArtifactBytes: number;
  maxTotalArtifactBytes: number;
}

/** 网页管理台配置；管理令牌未设置时整个管理台（页面与接口）不存在。 */
export interface AdminConfig {
  token: string | null;
  /** 管理页（apps/tcode-hub/admin-web 构建产物）目录，缺失时页面路由返回 404。 */
  webDir: string;
  /** 管理界面单次上传（更新源文件、插件包）的字节上限。 */
  maxUploadBytes: number;
}

/** 客户端写接口（控制同步、用量上报）的保护参数，规则见 hub.spec.md「客户端写接口的限速与终端总数上限」。 */
export interface ClientLimits {
  /** 每个来源地址的持续请求速率上限（次/秒）；0 表示不限速。 */
  ratePerSecond: number;
  /** 令牌桶容量，即允许的瞬时突发请求数。 */
  burst: number;
  /** 终端登记总数上限；0 表示不限制。 */
  maxTerminals: number;
}

/** 用量统计的明细保留策略，规则见 hub.spec.md「用量汇总与明细保留」。 */
export interface UsageSettings {
  /** 明细保留天数；0 表示不清理。清理只删明细，按日汇总的统计不受影响。 */
  retentionDays: number;
}

export interface HubConfig {
  host: string;
  port: number;
  /** 承载 SQLite、静态文件、插件包与分享附件的唯一数据根目录。 */
  dataDir: string;
  /** 分享落地页（packages/web 构建产物）目录，缺失时落地页路由返回 404。 */
  webDir: string;
  /** 反向代理或域名场景下显式指定的对外地址；未设置时按请求头推导。 */
  publicUrl: string | null;
  share: ShareLimits;
  admin: AdminConfig;
  clients: ClientLimits;
  usage: UsageSettings;
}

const HUB_DEFAULT_PORT = 51234;
const ADMIN_TOKEN_MIN_LENGTH = 16;
/** 客户端本地保留 30 天用量并会重传，明细保留期不得短于这个范围，否则重传的事件无法去重。 */
const USAGE_RETENTION_MIN_DAYS = 31;

function readPositiveNumber(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`环境变量 ${name} 必须是正数，当前值: ${raw}`);
  }
  return value;
}

/** 读取不小于下限的整数；非法取值直接报错，异常信息带上下限与当前值。 */
function readInteger(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  minimum: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new Error(`环境变量 ${name} 必须是不小于 ${minimum} 的整数，当前值: ${raw}`);
  }
  return value;
}

/** 读取用量明细保留天数：未设置或为 0 表示不清理，否则必须是不小于下限的整数。 */
function readUsageRetentionDays(env: NodeJS.ProcessEnv): number {
  const raw = env.HUB_USAGE_RETENTION_DAYS?.trim();
  if (!raw) return 0;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || (value !== 0 && value < USAGE_RETENTION_MIN_DAYS)) {
    throw new Error(
      `环境变量 HUB_USAGE_RETENTION_DAYS 必须是 0（不清理）或不小于 ${USAGE_RETENTION_MIN_DAYS} 的整数，当前值: ${raw}`,
    );
  }
  return value;
}

function readPublicUrl(env: NodeJS.ProcessEnv): string | null {
  const raw = env.HUB_PUBLIC_URL?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`环境变量 HUB_PUBLIC_URL 不是合法 URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`环境变量 HUB_PUBLIC_URL 仅支持 http/https: ${raw}`);
  }
  return url.origin;
}

/** 令牌过短时直接报错而不是静默关闭：管理员显式想开启管理台，却给了弱口令。 */
function readAdminToken(env: NodeJS.ProcessEnv): string | null {
  const token = env.HUB_ADMIN_TOKEN?.trim();
  if (!token) return null;
  if (token.length < ADMIN_TOKEN_MIN_LENGTH) {
    throw new Error(
      `环境变量 HUB_ADMIN_TOKEN 去除首尾空白后至少需要 ${ADMIN_TOKEN_MIN_LENGTH} 个字符，当前长度: ${token.length}`,
    );
  }
  return token;
}

export function loadHubConfig(env: NodeJS.ProcessEnv = process.env): HubConfig {
  const shareTtlMs = Math.round(readPositiveNumber(env, "HUB_SHARE_TTL_DAYS", 30) * DAY_MS);
  return {
    host: env.HUB_HOST?.trim() || "0.0.0.0",
    port: readPositiveNumber(env, "HUB_PORT", HUB_DEFAULT_PORT),
    dataDir: resolve(env.HUB_DATA_DIR?.trim() || "./data"),
    webDir: resolve(env.HUB_WEB_DIR?.trim() || join(import.meta.dirname, "web")),
    publicUrl: readPublicUrl(env),
    share: {
      ttlMs: shareTtlMs,
      minTtlMs: Math.min(MIN_SHARE_TTL_FLOOR_MS, shareTtlMs),
      maxTtlMs: Math.max(shareTtlMs, MAX_SHARE_TTL_CEIL_MS),
      maxRows: Math.round(readPositiveNumber(env, "HUB_SHARE_MAX_ROWS", 20_000)),
      maxPayloadBytes: Math.round(
        readPositiveNumber(env, "HUB_SHARE_MAX_PAYLOAD_MB", 32) * MEGABYTE,
      ),
      maxArtifactCount: Math.round(readPositiveNumber(env, "HUB_SHARE_MAX_ARTIFACTS", 50)),
      maxArtifactBytes: Math.round(
        readPositiveNumber(env, "HUB_SHARE_MAX_ARTIFACT_MB", 32) * MEGABYTE,
      ),
      maxTotalArtifactBytes: Math.round(
        readPositiveNumber(env, "HUB_SHARE_MAX_TOTAL_ARTIFACT_MB", 128) * MEGABYTE,
      ),
    },
    admin: {
      token: readAdminToken(env),
      webDir: resolve(env.HUB_ADMIN_WEB_DIR?.trim() || join(import.meta.dirname, "admin")),
      maxUploadBytes: Math.round(
        readPositiveNumber(env, "HUB_ADMIN_MAX_UPLOAD_MB", 2048) * MEGABYTE,
      ),
    },
    clients: {
      ratePerSecond: readInteger(env, "HUB_CLIENT_RATE_PER_SECOND", 100, 0),
      burst: readInteger(env, "HUB_CLIENT_RATE_BURST", 300, 1),
      maxTerminals: readInteger(env, "HUB_MAX_TERMINALS", 10_000, 0),
    },
    usage: { retentionDays: readUsageRetentionDays(env) },
  };
}

export interface HubPaths {
  database: string;
  staticDir: string;
  pluginsDir: string;
  sharesDir: string;
  /** 管理界面上传的暂存目录，位于数据目录内以保证与目标同一文件系统、可原子重命名；不对外提供。 */
  uploadsDir: string;
}

export function resolveHubPaths(config: HubConfig): HubPaths {
  const staticDir = join(config.dataDir, "static");
  return {
    database: join(config.dataDir, "hub.sqlite"),
    staticDir,
    pluginsDir: join(config.dataDir, "plugins"),
    sharesDir: join(config.dataDir, "shares"),
    uploadsDir: join(config.dataDir, "uploads"),
  };
}

export function ensureHubDirectories(paths: HubPaths): void {
  for (const dir of [paths.staticDir, paths.pluginsDir, paths.sharesDir]) {
    mkdirSync(dir, { recursive: true });
  }
}
