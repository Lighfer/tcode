import type { SQLInputValue } from "node:sqlite";
import type { AccessMode } from "../share/shareWire.js";
import type { HubDatabase } from "./database.js";
import {
  SUMMARY_COLUMNS,
  toManagedSummary,
  toRecord,
  toSummaryFields,
  type NewPreparation,
  type ShareArtifactRecord,
  type ShareConfirmation,
  type ShareManagedCursor,
  type ShareManagedRow,
  type ShareManagedSummary,
  type ShareRecord,
  type ShareRow,
  type ShareStatus,
  type ShareSummary,
  type ShareSummaryFields,
  type ShareSummaryRow,
} from "./shareRecords.js";

export type {
  ShareArtifactRecord,
  ShareManagedCursor,
  ShareManagedSummary,
  ShareRecord,
  ShareStatus,
  ShareSummaryFields,
};

/** 分享元信息、正文载荷与附件索引的 SQLite 存储。 */
export class ShareStore {
  constructor(private readonly db: HubDatabase) {}

  findById(id: string): ShareRecord | undefined {
    return this.findOne("id", id);
  }

  /** 只读取摘要列，不读取可能高达 32 MB 的正文与内容块，供设备自助管理接口使用。 */
  findSummaryById(id: string): ShareSummaryFields | undefined {
    const row = this.db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM shares WHERE id = ?`).get(id) as
      | ShareSummaryRow
      | undefined;
    return row ? toSummaryFields(row) : undefined;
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
           payload_sha256, artifact_count, status, created_at, expires_at, publisher_ip, ttl_ms, source_session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'preparing', ?, ?, ?, ?, ?)`,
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
        preparation.ttlMs ?? null,
        preparation.sourceSessionId ?? null,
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
        `SELECT ${SUMMARY_COLUMNS},
           (SELECT COUNT(*) FROM share_artifacts WHERE share_id = shares.id) AS uploaded
         FROM shares WHERE status = 'confirmed' ORDER BY confirmed_at DESC`,
      )
      .all() as unknown as Array<ShareSummaryRow & { uploaded: number }>;
    return rows.map((row) => ({ ...toSummaryFields(row), uploadedArtifacts: row.uploaded }));
  }

  /**
   * 按所有者分页查询未过期的已确认分享（含生效中与已撤销），严格对齐覆盖索引 shares_owner_mine。
   * 仅读取索引内列并多取 1 行用于判断是否有下一页，避免回表触碰 rows_json 溢出页。
   */
  listByOwner(options: {
    ownerId: string;
    now: number;
    limit: number;
    cursor?: ShareManagedCursor;
  }): ShareManagedSummary[] {
    const fetchLimit = options.limit + 1;
    const rows = options.cursor
      ? (this.db
          .prepare(
            `SELECT id, code, title, access_mode, confirmed_at, expires_at, revoked_at, source_session_id
             FROM shares
             WHERE owner_id = ? AND status = 'confirmed' AND expires_at > ?
               AND confirmed_at <= ? AND (confirmed_at < ? OR id < ?)
             ORDER BY confirmed_at DESC, id DESC
             LIMIT ?`,
          )
          .all(
            options.ownerId,
            options.now,
            options.cursor.confirmedAt,
            options.cursor.confirmedAt,
            options.cursor.id,
            fetchLimit,
          ) as unknown as ShareManagedRow[])
      : (this.db
          .prepare(
            `SELECT id, code, title, access_mode, confirmed_at, expires_at, revoked_at, source_session_id
             FROM shares
             WHERE owner_id = ? AND status = 'confirmed' AND expires_at > ?
             ORDER BY confirmed_at DESC, id DESC
             LIMIT ?`,
          )
          .all(options.ownerId, options.now, fetchLimit) as unknown as ShareManagedRow[]);
    return rows.map(toManagedSummary);
  }

  /** 更新设备所有分享的访问模式与/或过期时间；不改写创建时的 ttl_ms，保持重放幂等。 */
  updateManaged(
    id: string,
    ownerId: string,
    patch: { accessMode?: AccessMode; expiresAt?: number },
  ): boolean {
    const sets: string[] = [];
    const params: SQLInputValue[] = [];
    if (patch.accessMode !== undefined) {
      sets.push("access_mode = ?");
      params.push(patch.accessMode);
    }
    if (patch.expiresAt !== undefined) {
      sets.push("expires_at = ?");
      params.push(patch.expiresAt);
    }
    if (sets.length === 0) return false;
    params.push(id, ownerId);
    const result = this.db
      .prepare(
        `UPDATE shares SET ${sets.join(", ")} WHERE id = ? AND owner_id = ? AND status = 'confirmed'`,
      )
      .run(...params);
    return Number(result.changes) > 0;
  }

  /** 幂等软撤销：保留记录与附件文件以便恢复，首次撤销记录 revoked_at。 */
  revoke(id: string, ownerId: string, now: number): boolean {
    const result = this.db
      .prepare(
        `UPDATE shares SET revoked_at = COALESCE(revoked_at, ?)
         WHERE id = ? AND owner_id = ? AND status = 'confirmed'`,
      )
      .run(now, id, ownerId);
    return Number(result.changes) > 0;
  }

  /** 幂等恢复已撤销分享，不改变既有 expires_at。 */
  restore(id: string, ownerId: string): boolean {
    const result = this.db
      .prepare(
        `UPDATE shares SET revoked_at = NULL
         WHERE id = ? AND owner_id = ? AND status = 'confirmed'`,
      )
      .run(id, ownerId);
    return Number(result.changes) > 0;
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
