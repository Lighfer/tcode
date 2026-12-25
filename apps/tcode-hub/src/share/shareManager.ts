import type {
  ShareManagedCursor,
  ShareManagedSummary,
  ShareSummaryFields,
} from "../store/shares.js";
import {
  artifactUrlMaxTtlSeconds,
  managedShareData,
  parseRequest,
  shareIdsWithArtifacts,
  type ShareDeps,
} from "./shareDeps.js";
import { shareErrors } from "./shareErrors.js";
import { discardShare } from "./shareLifecycle.js";
import { assertTtlWithinBounds, managedUpdateRequestSchema } from "./shareWire.js";

const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 100;
const CURSOR_PATTERN = /^[A-Za-z0-9_-]{1,512}$/u;

function parseLimit(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PAGE_LIMIT;
  if (!/^\d+$/u.test(raw)) {
    throw shareErrors.invalidRequest(
      `limit 必须是 1 到 ${MAX_PAGE_LIMIT} 之间的整数，当前值: ${raw}`,
    );
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_PAGE_LIMIT) {
    throw shareErrors.invalidRequest(`limit 必须在 1 到 ${MAX_PAGE_LIMIT} 之间，当前值: ${raw}`);
  }
  return value;
}

function encodeCursor(confirmedAt: number, id: string): string {
  return Buffer.from(JSON.stringify({ c: confirmedAt, id }), "utf8").toString("base64url");
}

function parseCursor(raw: string | undefined): ShareManagedCursor | undefined {
  if (raw === undefined) return undefined;
  if (!CURSOR_PATTERN.test(raw)) {
    throw shareErrors.invalidRequest("cursor 参数格式无效");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw shareErrors.invalidRequest("cursor 参数无法解码");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw shareErrors.invalidRequest("cursor 参数结构无效");
  }
  const record = parsed as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.length !== 2 ||
    typeof record.c !== "number" ||
    !Number.isSafeInteger(record.c) ||
    record.c < 0 ||
    typeof record.id !== "string" ||
    record.id.trim().length === 0 ||
    record.id.length > 128
  ) {
    throw shareErrors.invalidRequest("cursor 参数字段无效");
  }
  return { confirmedAt: record.c, id: record.id };
}

/**
 * 设备自助管理链路（`/api/v1/shares/mine*`）：
 * 所有者由设备 Bearer 令牌 SHA-256 确定，非所有者、未确认与不存在统一返回 404 / 3211，已过期返回 410 / 3212。
 */
export class ShareManager {
  constructor(private readonly deps: ShareDeps) {}

  listMine(ownerId: string, query: { limit?: string; cursor?: string }, origin: string) {
    const limit = parseLimit(query.limit);
    const cursor = parseCursor(query.cursor);
    const rows = this.deps.store.listByOwner({
      ownerId,
      now: this.deps.now(),
      limit,
      cursor,
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const withArtifacts = shareIdsWithArtifacts(
      this.deps.db,
      page.map((share) => share.id),
    );
    const items = page.map((share) => this.managedView(share, origin, withArtifacts.has(share.id)));
    if (!hasMore) return { items };
    const last = page.at(-1)!;
    return {
      items,
      next_cursor: encodeCursor(last.confirmedAt, last.id),
    };
  }

  updateMine(ownerId: string, shareId: string, body: unknown, origin: string) {
    const request = parseRequest(managedUpdateRequestSchema, body, "修改分享请求");
    assertTtlWithinBounds(request.ttl_ms, this.deps.limits);
    const now = this.deps.now();
    this.requireOwnedConfirmed(ownerId, shareId, now);
    const expiresAt = request.ttl_ms === undefined ? undefined : now + request.ttl_ms;
    this.deps.store.updateManaged(shareId, ownerId, {
      accessMode: request.access_mode,
      expiresAt,
    });
    const updated = this.deps.store.findSummaryById(shareId);
    if (!updated) throw shareErrors.notFound();
    return this.managedView(updated, origin);
  }

  revokeMine(ownerId: string, shareId: string, origin: string) {
    const now = this.deps.now();
    this.requireOwnedConfirmed(ownerId, shareId, now);
    this.deps.store.revoke(shareId, ownerId, now);
    const updated = this.deps.store.findSummaryById(shareId);
    if (!updated) throw shareErrors.notFound();
    return this.managedView(updated, origin);
  }

  restoreMine(ownerId: string, shareId: string, origin: string) {
    const now = this.deps.now();
    this.requireOwnedConfirmed(ownerId, shareId, now);
    this.deps.store.restore(shareId, ownerId);
    const updated = this.deps.store.findSummaryById(shareId);
    if (!updated) throw shareErrors.notFound();
    return this.managedView(updated, origin);
  }

  async deleteMine(ownerId: string, shareId: string): Promise<null> {
    const now = this.deps.now();
    const share = this.requireOwnedConfirmed(ownerId, shareId, now);
    await discardShare(this.deps.store, this.deps.files, share.id);
    return null;
  }

  private requireOwnedConfirmed(ownerId: string, shareId: string, now: number): ShareSummaryFields {
    const share = this.deps.store.findSummaryById(shareId);
    if (!share || share.ownerId !== ownerId || share.status !== "confirmed") {
      throw shareErrors.notFound();
    }
    if (share.expiresAt <= now) throw shareErrors.expired();
    return share;
  }

  private managedView(
    share: ShareManagedSummary | ShareSummaryFields,
    origin: string,
    hasArtifacts = shareIdsWithArtifacts(this.deps.db, [share.id]).has(share.id),
  ) {
    return managedShareData(share, origin, {
      artifactUrlMaxTtlSeconds: artifactUrlMaxTtlSeconds({
        expiresAt: share.expiresAt,
        now: this.deps.now(),
        hasArtifacts,
        revoked: share.revokedAt !== null,
      }),
    });
  }
}
