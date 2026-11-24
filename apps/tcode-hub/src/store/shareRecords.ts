import type { AccessMode } from "../share/shareWire.js";

export type ShareStatus = "preparing" | "confirmed";

export interface ShareRecord {
  id: string;
  code: string;
  ownerId: string;
  clientRequestId: string;
  title: string;
  accessMode: AccessMode;
  payloadSha256: string;
  artifactCount: number;
  status: ShareStatus;
  rowsJson: string | null;
  contentBlocksJson: string | null;
  contentBlocksSha256: string | null;
  projectionSha256: string | null;
  artifactSetSha256: string | null;
  createdAt: number;
  confirmedAt: number | null;
  /** 准备阶段是确认期限，确认后是分享有效期。 */
  expiresAt: number;
  /** 创建分享时发布请求的连接 IP；升级前的分享、取不到或非法的来源为 null。 */
  publisherIp: string | null;
  /** 准备阶段选定的自定义有效时长（毫秒）；未指定或历史分享为 null。 */
  ttlMs: number | null;
  /** 来源会话 ID（不透明字符串）；未上传或历史分享为 null。 */
  sourceSessionId: string | null;
  /** 设备所有者软撤销的时间戳（毫秒）；生效中的分享为 null。 */
  revokedAt: number | null;
}

export interface ShareArtifactRecord {
  artifactId: string;
  sizeBytes: number;
  descriptorJson: string;
}

export type ShareSummaryFields = Omit<ShareRecord, "rowsJson" | "contentBlocksJson">;

export interface ShareSummary extends ShareSummaryFields {
  uploadedArtifacts: number;
}

/** `/api/v1/shares/mine` 列表项对应的覆盖索引投影，绝不触碰正文大字段。 */
export interface ShareManagedSummary {
  id: string;
  code: string;
  title: string;
  accessMode: AccessMode;
  confirmedAt: number;
  expiresAt: number;
  revokedAt: number | null;
  sourceSessionId: string | null;
}

export interface ShareManagedCursor {
  confirmedAt: number;
  id: string;
}

export type NewPreparation = Pick<
  ShareRecord,
  | "id"
  | "code"
  | "ownerId"
  | "clientRequestId"
  | "title"
  | "accessMode"
  | "payloadSha256"
  | "artifactCount"
  | "createdAt"
  | "expiresAt"
> & {
  /** 已规范化的连接 IP；调用方不提供时按未知来源记为 null。 */
  publisherIp?: string | null;
  /** 可选自定义有效期（毫秒）；缺省记为 null，确认时取配置默认有效期。 */
  ttlMs?: number | null;
  /** 可选来源会话 ID；缺省记为 null。 */
  sourceSessionId?: string | null;
};

export interface ShareConfirmation {
  rowsJson: string;
  contentBlocksJson?: string | null;
  contentBlocksSha256?: string | null;
  projectionSha256: string;
  artifactSetSha256: string;
  confirmedAt: number;
  expiresAt: number;
}

export interface ShareRow {
  id: string;
  code: string;
  owner_id: string;
  client_request_id: string;
  title: string;
  access_mode: AccessMode;
  payload_sha256: string;
  artifact_count: number;
  status: ShareStatus;
  rows_json: string | null;
  content_blocks_json: string | null;
  content_blocks_sha256: string | null;
  projection_sha256: string | null;
  artifact_set_sha256: string | null;
  created_at: number;
  confirmed_at: number | null;
  expires_at: number;
  publisher_ip: string | null;
  ttl_ms: number | null;
  source_session_id: string | null;
  revoked_at: number | null;
}

/** 不含分享正文（rows_json）与内容块（content_blocks_json）的列；两者单条最大 32 MB。 */
export type ShareSummaryRow = Omit<ShareRow, "rows_json" | "content_blocks_json">;

export interface ShareManagedRow {
  id: string;
  code: string;
  title: string;
  access_mode: AccessMode;
  confirmed_at: number;
  expires_at: number;
  revoked_at: number | null;
  source_session_id: string | null;
}

export const SUMMARY_COLUMNS = `id, code, owner_id, client_request_id, title, access_mode, payload_sha256, artifact_count,
  status, content_blocks_sha256, projection_sha256, artifact_set_sha256,
  created_at, confirmed_at, expires_at, publisher_ip, ttl_ms, source_session_id, revoked_at`;

export function toSummaryFields(row: ShareSummaryRow): ShareSummaryFields {
  return {
    id: row.id,
    code: row.code,
    ownerId: row.owner_id,
    clientRequestId: row.client_request_id,
    title: row.title,
    accessMode: row.access_mode,
    payloadSha256: row.payload_sha256,
    artifactCount: row.artifact_count,
    status: row.status,
    contentBlocksSha256: row.content_blocks_sha256,
    projectionSha256: row.projection_sha256,
    artifactSetSha256: row.artifact_set_sha256,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    expiresAt: row.expires_at,
    publisherIp: row.publisher_ip,
    ttlMs: row.ttl_ms,
    sourceSessionId: row.source_session_id,
    revokedAt: row.revoked_at,
  };
}

export function toRecord(row: ShareRow): ShareRecord {
  return {
    ...toSummaryFields(row),
    rowsJson: row.rows_json,
    contentBlocksJson: row.content_blocks_json,
  };
}

export function toManagedSummary(row: ShareManagedRow): ShareManagedSummary {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    accessMode: row.access_mode,
    confirmedAt: row.confirmed_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    sourceSessionId: row.source_session_id,
  };
}
