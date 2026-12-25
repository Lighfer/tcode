import type { z } from "zod";
import type { ShareLimits } from "../config.js";
import type { HubDatabase } from "../store/database.js";
import type {
  ShareManagedSummary,
  ShareRecord,
  ShareStore,
  ShareSummaryFields,
} from "../store/shares.js";
import type { ArtifactUrlSigner } from "./artifactUrlSigner.js";
import { shareErrors } from "./shareErrors.js";
import type { ShareFiles } from "./shareFiles.js";

/** 发布与访问两条链路共用的依赖；now 可注入，便于在测试中推进时间。 */
export interface ShareDeps {
  limits: ShareLimits;
  db: HubDatabase;
  store: ShareStore;
  files: ShareFiles;
  signer: ArtifactUrlSigner;
  now(): number;
}

/** 预览与导入附件下载地址的实际签名有效期，供查看器签发与管理 DTO 投影共用。 */
export const PREVIEW_URL_TTL_MS = 60 * 60 * 1000;
export const IMPORT_GRANT_TTL_MS = 60 * 60 * 1000;
export const ARTIFACT_URL_MAX_TTL_MS = Math.max(PREVIEW_URL_TTL_MS, IMPORT_GRANT_TTL_MS);

/** 批量查询一页分享里哪些仍登记有附件；只命中 share_artifacts 主键，不做逐条 N+1 查询。 */
export function shareIdsWithArtifacts(
  db: HubDatabase,
  shareIds: readonly string[],
): ReadonlySet<string> {
  if (shareIds.length === 0) return new Set();
  const placeholders = shareIds.map(() => "?").join(", ");
  const rows = db
    .prepare(`SELECT DISTINCT share_id FROM share_artifacts WHERE share_id IN (${placeholders})`)
    .all(...shareIds) as Array<{ share_id: string }>;
  return new Set(rows.map((row) => row.share_id));
}

/**
 * 管理列表里的附件访问剩余时限：取实际签名 TTL 与分享剩余有效期的最小值，向上取整到秒。
 * 无附件、已撤销或已过期时没有仍有效的附件地址，返回 0。
 */
export function artifactUrlMaxTtlSeconds(input: {
  expiresAt: number;
  now: number;
  hasArtifacts: boolean;
  revoked: boolean;
}): number {
  if (!input.hasArtifacts || input.revoked) return 0;
  return Math.max(
    0,
    Math.ceil(Math.min(ARTIFACT_URL_MAX_TTL_MS, input.expiresAt - input.now) / 1000),
  );
}

/** 落地页按中文站路径签发，客户端会按界面语言改写前缀。 */
export function shareUrlOf(origin: string, code: string): string {
  return `${origin}/cn/share/${code}`;
}

export function shareRecordData(share: ShareRecord, origin: string) {
  return {
    share_code: share.code,
    share_url: shareUrlOf(origin, share.code),
    access_mode: share.accessMode,
    expires_at: share.expiresAt,
  };
}

/**
 * 组装设备自助管理视图（`/api/v1/shares/mine*`）。
 * 绝不返回 publisherIp；source_session_id 为空时省略该键，不返回 null。
 */
export function managedShareData(
  share: ShareManagedSummary | ShareSummaryFields,
  origin: string,
  options: { artifactUrlMaxTtlSeconds?: number } = {},
) {
  const createdAt =
    "createdAt" in share ? (share.confirmedAt ?? share.createdAt) : share.confirmedAt;
  return {
    share_id: share.id,
    share_code: share.code,
    share_url: shareUrlOf(origin, share.code),
    title: share.title,
    access_mode: share.accessMode,
    status: share.revokedAt !== null ? ("revoked" as const) : ("active" as const),
    created_at: createdAt,
    expires_at: share.expiresAt,
    ...(options.artifactUrlMaxTtlSeconds === undefined
      ? {}
      : { artifact_url_max_ttl_seconds: options.artifactUrlMaxTtlSeconds }),
    ...(share.sourceSessionId !== null ? { source_session_id: share.sourceSessionId } : {}),
  };
}

/** 校验请求体；失败统一转成 3203，只说明是哪一部分不符合约定。 */
export function parseRequest<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw shareErrors.invalidRequest(`${label}不符合约定`);
  return result.data;
}
