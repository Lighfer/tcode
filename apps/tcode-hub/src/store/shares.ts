import type { AccessMode } from "../share/shareWire.js";
import type { HubDatabase } from "./database.js";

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
}

export interface ShareArtifactRecord {
  artifactId: string;
  sizeBytes: number;
  descriptorJson: string;
}

interface ShareSummary extends Omit<ShareRecord, "rowsJson" | "contentBlocksJson"> {
  uploadedArtifacts: number;
}

interface ShareRow {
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
}

/** 不含分享正文（rows_json）与内容块（content_blocks_json）的列；两者单条最大 32 MB。 */
type ShareSummaryRow = Omit<ShareRow, "rows_json" | "content_blocks_json">;

function toSummaryFields(
  row: ShareSummaryRow,
): Omit<ShareRecord, "rowsJson" | "contentBlocksJson"> {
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
  };
}

function toRecord(row: ShareRow): ShareRecord {
  return {
    ...toSummaryFields(row),
    rowsJson: row.rows_json,
    contentBlocksJson: row.content_blocks_json,
  };
}

type NewPreparation = Pick<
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
};

interface ShareConfirmation {
  rowsJson: string;
  contentBlocksJson?: string | null;
  contentBlocksSha256?: string | null;
  projectionSha256: string;
  artifactSetSha256: string;
  confirmedAt: number;
  expiresAt: number;
}

export class ShareStore {
  constructor(private readonly db: HubDatabase) {}

  findById(id: string): ShareRecord | undefined {
    return this.findOne("id", id);
  }

  findByCode(code: string): ShareRecord | undefined {
    return this.findOne("code", code);
  }

  findByOwnerRequest(ownerId: string, clientRequestId: string): ShareRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM shares WHERE owner_id = ? AND client_request_id = ?")
      .get(ownerId, clientRequestId) as ShareRow | undefined;
    return row ? toRecord(row) : undefined;
  }

  private findOne(column: "id" | "code", value: string): ShareRecord | undefined {
    const row = this.db.prepare(`SELECT * FROM shares WHERE ${column} = ?`).get(value) as
      | ShareRow
      | undefined;
    return row ? toRecord(row) : undefined;
  }

  createPreparation(preparation: NewPreparation): void {
    this.db
      .prepare(
        `INSERT INTO shares (id, code, owner_id, client_request_id, title, access_mode,
           payload_sha256, artifact_count, status, created_at, expires_at, publisher_ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'preparing', ?, ?, ?)`,
      )
      .run(
        preparation.id,
        preparation.code,
        preparation.ownerId,
        preparation.clientRequestId,
        preparation.title,
        preparation.accessMode,
        preparation.payloadSha256,
        preparation.artifactCount,
        preparation.createdAt,
        preparation.expiresAt,
        preparation.publisherIp ?? null,
      );
  }

  /** 仅当仍处于准备阶段时才确认，返回是否发生了状态变更。 */
  confirm(id: string, confirmation: ShareConfirmation): boolean {
    const result = this.db
      .prepare(
        `UPDATE shares SET status = 'confirmed', rows_json = ?, projection_sha256 = ?,
           artifact_set_sha256 = ?, content_blocks_json = ?, content_blocks_sha256 = ?, confirmed_at = ?, expires_at = ?
         WHERE id = ? AND status = 'preparing'`,
      )
      .run(
        confirmation.rowsJson,
        confirmation.projectionSha256,
        confirmation.artifactSetSha256,
        confirmation.contentBlocksJson ?? null,
        confirmation.contentBlocksSha256 ?? null,
        confirmation.confirmedAt,
        confirmation.expiresAt,
        id,
      );
    return Number(result.changes) > 0;
  }

  upsertArtifact(shareId: string, artifact: ShareArtifactRecord): void {
    this.db
      .prepare(
        `INSERT INTO share_artifacts (share_id, artifact_id, size_bytes, descriptor_json)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(share_id, artifact_id) DO UPDATE SET
           size_bytes = excluded.size_bytes, descriptor_json = excluded.descriptor_json`,
      )
      .run(shareId, artifact.artifactId, artifact.sizeBytes, artifact.descriptorJson);
  }

  listArtifacts(shareId: string): ShareArtifactRecord[] {
    const rows = this.db
      .prepare(
        "SELECT artifact_id, size_bytes, descriptor_json FROM share_artifacts WHERE share_id = ? ORDER BY artifact_id",
      )
      .all(shareId) as Array<{ artifact_id: string; size_bytes: number; descriptor_json: string }>;
    return rows.map((row) => ({
      artifactId: row.artifact_id,
      sizeBytes: row.size_bytes,
      descriptorJson: row.descriptor_json,
    }));
  }

  findArtifact(shareId: string, artifactId: string): ShareArtifactRecord | undefined {
    const row = this.db
      .prepare(
        "SELECT artifact_id, size_bytes, descriptor_json FROM share_artifacts WHERE share_id = ? AND artifact_id = ?",
      )
      .get(shareId, artifactId) as
      | { artifact_id: string; size_bytes: number; descriptor_json: string }
      | undefined;
    return row
      ? {
          artifactId: row.artifact_id,
          sizeBytes: row.size_bytes,
          descriptorJson: row.descriptor_json,
        }
      : undefined;
  }

  /** 已上传附件的字节总数，排除指定附件（重传覆盖时不应重复计入）。 */
  sumArtifactBytes(shareId: string, excludeArtifactId?: string): number {
    const row = this.db
      .prepare(
        "SELECT COALESCE(SUM(size_bytes), 0) AS total FROM share_artifacts WHERE share_id = ? AND artifact_id != ?",
      )
      .get(shareId, excludeArtifactId ?? "") as { total: number };
    return row.total;
  }

  /**
   * 已确认分享的摘要，按确认时间倒序。只选择摘要列：原先 `SELECT shares.*` 会把每条分享的正文
   * 与内容块（单条最大 32 MB）读进内存再丢弃，100 条分享就要读约 74 MB、阻塞事件循环 1 秒以上。
   */
  listConfirmed(): ShareSummary[] {
    const rows = this.db
      .prepare(
        `SELECT id, code, owner_id, client_request_id, title, access_mode, payload_sha256, artifact_count,
           status, content_blocks_sha256, projection_sha256, artifact_set_sha256,
           created_at, confirmed_at, expires_at, publisher_ip,
           (SELECT COUNT(*) FROM share_artifacts WHERE share_id = shares.id) AS uploaded
         FROM shares WHERE status = 'confirmed' ORDER BY confirmed_at DESC`,
      )
      .all() as unknown as Array<ShareSummaryRow & { uploaded: number }>;
    return rows.map((row) => ({ ...toSummaryFields(row), uploadedArtifacts: row.uploaded }));
  }

  /** 已确认分享的数量。概览只需要计数，不得为此读取分享内容。 */
  countConfirmed(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM shares WHERE status = 'confirmed'")
      .get() as { count: number };
    return row.count;
  }

  listExpiredIds(now: number): string[] {
    const rows = this.db.prepare("SELECT id FROM shares WHERE expires_at <= ?").all(now) as Array<{
      id: string;
    }>;
    return rows.map((row) => row.id);
  }

  /** 删除分享及其附件记录（附件表随外键级联删除）。 */
  delete(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM shares WHERE id = ?").run(id).changes) > 0;
  }
}
