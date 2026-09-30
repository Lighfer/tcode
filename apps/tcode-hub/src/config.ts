import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const MEGABYTE = 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 会话分享的服务端上限，随 capabilities 一并告知客户端。 */
export interface ShareLimits {
  ttlMs: number;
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
}

const HUB_DEFAULT_PORT = 51234;
const ADMIN_TOKEN_MIN_LENGTH = 16;

function readPositiveNumber(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`环境变量 ${name} 必须是正数，当前值: ${raw}`);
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
  return {
    host: env.HUB_HOST?.trim() || "0.0.0.0",
    port: readPositiveNumber(env, "HUB_PORT", HUB_DEFAULT_PORT),
    dataDir: resolve(env.HUB_DATA_DIR?.trim() || "./data"),
    webDir: resolve(env.HUB_WEB_DIR?.trim() || join(import.meta.dirname, "web")),
    publicUrl: readPublicUrl(env),
    share: {
      ttlMs: Math.round(readPositiveNumber(env, "HUB_SHARE_TTL_DAYS", 30) * DAY_MS),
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
  };
}

/** 内置模型目录发布文件在静态根目录下的 URL 路径，客户端通过 configs 下发的完整 URL 拉取。 */
export const BUILTIN_RELEASE_URL_PATH = "/zcode/builtin/release.json";

export interface HubPaths {
  database: string;
  staticDir: string;
  pluginsDir: string;
  sharesDir: string;
  /** 管理界面上传的暂存目录，位于数据目录内以保证与目标同一文件系统、可原子重命名；不对外提供。 */
  uploadsDir: string;
  builtinReleaseFile: string;
}

export function resolveHubPaths(config: HubConfig): HubPaths {
  const staticDir = join(config.dataDir, "static");
  return {
    database: join(config.dataDir, "hub.sqlite"),
    staticDir,
    pluginsDir: join(config.dataDir, "plugins"),
    sharesDir: join(config.dataDir, "shares"),
    uploadsDir: join(config.dataDir, "uploads"),
    builtinReleaseFile: join(staticDir, ...BUILTIN_RELEASE_URL_PATH.split("/").filter(Boolean)),
  };
}

export function ensureHubDirectories(paths: HubPaths): void {
  for (const dir of [paths.staticDir, paths.pluginsDir, paths.sharesDir]) {
    mkdirSync(dir, { recursive: true });
  }
}
