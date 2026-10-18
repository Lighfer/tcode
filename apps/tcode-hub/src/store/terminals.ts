import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { SQLInputValue } from "node:sqlite";
import type { HubDatabase } from "./database.js";

export const TERMINAL_ONLINE_WINDOW_MS = 45_000;
const DAY_MS = 86_400_000;
/** 安装标识与 Hub 实例标识共用的随机 UUID 小写格式。 */
export const TERMINAL_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export interface TerminalSyncInput {
  readonly id: string;
  readonly credential: string;
  readonly platform: "win32" | "darwin" | "linux" | "web";
  readonly osVersion: string;
  readonly architecture: string;
  readonly appVersion: string;
  readonly modelVersion?: { readonly instanceId: string; readonly revision: number } | null;
}

export interface HubTerminalInfo {
  readonly id: string;
  readonly platform: TerminalSyncInput["platform"];
  readonly osVersion: string;
  readonly architecture: string;
  readonly appVersion: string;
  readonly ipAddress: string | null;
  readonly modelVersion: { readonly instanceId: string; readonly revision: number } | null;
  readonly firstSeenAt: number;
  readonly lastSeenAt: number;
  readonly online: boolean;
}

interface TerminalRow {
  id: string;
  credential_digest: string;
  platform: TerminalSyncInput["platform"];
  os_version: string;
  architecture: string;
  app_version: string;
  ip_address: string | null;
  model_instance_id: string | null;
  model_revision: number | null;
  first_seen_at: number;
  last_seen_at: number;
}

/** 删除或清理涉及的数据量；`dryRun` 时是将要删除的数量。 */
export interface TerminalRemovalSummary {
  readonly terminals: number;
  readonly usageRecords: number;
  readonly deliveries: number;
}

export class TerminalInputError extends Error {}
export class TerminalCredentialError extends Error {
  constructor() {
    super("终端凭据不匹配");
  }
}
/** 所选终端仍在心跳：删除后它的下一次同步会立即重新登记，因此整体拒绝。 */
export class TerminalOnlineError extends Error {
  constructor(readonly onlineIds: readonly string[]) {
    super(`所选终端中有 ${onlineIds.length} 台在线，不能删除`);
  }
}

function credentialDigest(credential: string): string {
  return createHash("sha256").update(credential).digest("hex");
}

export function validateTerminalSyncInput(value: unknown): asserts value is TerminalSyncInput {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TerminalInputError("终端元信息必须是对象");
  }
  const input = value as TerminalSyncInput;
  if (typeof input.id !== "string" || !TERMINAL_ID_PATTERN.test(input.id)) {
    throw new TerminalInputError("终端 ID 格式不正确");
  }
  if (typeof input.credential !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(input.credential)) {
    throw new TerminalInputError("终端凭据格式不正确");
  }
  if (!["win32", "darwin", "linux", "web"].includes(input.platform)) {
    throw new TerminalInputError("终端操作系统不受支持");
  }
  for (const value of [input.osVersion, input.architecture, input.appVersion]) {
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value !== value.trim() ||
      value.length > 64 ||
      /[\p{Cc}]/u.test(value)
    ) {
      throw new TerminalInputError("终端版本或架构字段格式不正确");
    }
  }
  if (
    input.modelVersion !== undefined &&
    input.modelVersion !== null &&
    (typeof input.modelVersion !== "object" ||
      Array.isArray(input.modelVersion) ||
      typeof input.modelVersion.instanceId !== "string" ||
      !TERMINAL_ID_PATTERN.test(input.modelVersion.instanceId) ||
      !Number.isSafeInteger(input.modelVersion.revision) ||
      input.modelVersion.revision < 0)
  ) {
    throw new TerminalInputError("终端模型版本格式不正确");
  }
}

function toInfo(row: TerminalRow, now: number): HubTerminalInfo {
  return {
    id: row.id,
    platform: row.platform,
    osVersion: row.os_version,
    architecture: row.architecture,
    appVersion: row.app_version,
    ipAddress: row.ip_address,
    modelVersion:
      row.model_instance_id !== null && row.model_revision !== null
        ? { instanceId: row.model_instance_id, revision: row.model_revision }
        : null,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    online: now - row.last_seen_at <= TERMINAL_ONLINE_WINDOW_MS,
  };
}

/** 最小终端登记：只保存明确的运维字段，凭据仅存摘要，IP 来自 HTTP 连接而非客户端载荷。 */
export class TerminalStore {
  constructor(private readonly db: HubDatabase) {}

  sync(input: TerminalSyncInput, peerAddress: string | null, now = Date.now()): HubTerminalInfo {
    validateTerminalSyncInput(input);
    const digest = credentialDigest(input.credential);
    const current = this.find(input.id);
    if (
      current &&
      !timingSafeEqual(Buffer.from(current.credential_digest, "hex"), Buffer.from(digest, "hex"))
    ) {
      throw new TerminalCredentialError();
    }
    const address = peerAddress?.replace(/^::ffff:/u, "") ?? null;
    const ipAddress = address && isIP(address) ? address : null;
    const firstSeenAt = current?.first_seen_at ?? now;
    // 用量旁路不确认模型版本；只有控制同步显式携带的版本才更新其事实。
    const modelVersion =
      input.modelVersion === undefined && current
        ? { instanceId: current.model_instance_id, revision: current.model_revision }
        : input.modelVersion;
    this.db
      .prepare(
        `INSERT INTO terminals
         (id, credential_digest, platform, os_version, architecture, app_version, ip_address,
          model_instance_id, model_revision, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET platform = excluded.platform, os_version = excluded.os_version,
         architecture = excluded.architecture, app_version = excluded.app_version,
         ip_address = excluded.ip_address, model_instance_id = excluded.model_instance_id,
         model_revision = excluded.model_revision, last_seen_at = excluded.last_seen_at`,
      )
      .run(
        input.id,
        digest,
        input.platform,
        input.osVersion,
        input.architecture,
        input.appVersion,
        ipAddress,
        modelVersion?.instanceId ?? null,
        modelVersion?.revision ?? null,
        firstSeenAt,
        now,
      );
    return toInfo(this.find(input.id)!, now);
  }

  list(now = Date.now()): HubTerminalInfo[] {
    const rows = this.db
      .prepare("SELECT * FROM terminals ORDER BY last_seen_at DESC, id")
      .all() as unknown as TerminalRow[];
    return rows.map((row) => toInfo(row, now));
  }

  ids(): string[] {
    return (this.db.prepare("SELECT id FROM terminals ORDER BY id").all() as { id: string }[]).map(
      (row) => row.id,
    );
  }

  /**
   * 删除指定安装标识的离线终端及其用量明细；`dryRun` 只统计。不存在的标识跳过，含在线终端时整体拒绝。
   * 在线检查与删除在同一次同步调用内完成，期间不会有心跳写入插进来。
   */
  removeByIds(ids: readonly string[], dryRun: boolean, now = Date.now()): TerminalRemovalSummary {
    const unique = [...new Set(ids)];
    const placeholders = unique.map(() => "?").join(", ");
    const onlineIds = this.db
      .prepare(
        `SELECT id FROM terminals WHERE id IN (${placeholders}) AND last_seen_at >= ? ORDER BY id`,
      )
      .all(...unique, now - TERMINAL_ONLINE_WINDOW_MS) as { id: string }[];
    if (onlineIds.length > 0) throw new TerminalOnlineError(onlineIds.map((row) => row.id));
    return this.removeWhere(`id IN (${placeholders})`, unique, dryRun);
  }

  /** 清理超过指定天数没有连接的终端；在线窗口只有 45 秒，选中范围天然不含在线终端。 */
  removeStale(offlineDays: number, dryRun: boolean, now = Date.now()): TerminalRemovalSummary {
    return this.removeWhere("last_seen_at < ?", [now - offlineDays * DAY_MS], dryRun);
  }

  /**
   * 用量明细引用终端且没有级联，必须先于终端删除；消息送达记录由外键级联清理，消息本身保留。
   * 数量统计与删除条件相同，因此预览与实际删除一致。
   */
  private removeWhere(
    where: string,
    params: SQLInputValue[],
    dryRun: boolean,
  ): TerminalRemovalSummary {
    const selected = `SELECT id FROM terminals WHERE ${where}`;
    const count = (sql: string) => (this.db.prepare(sql).get(...params) as { n: number }).n;
    const summary: TerminalRemovalSummary = {
      terminals: count(`SELECT COUNT(*) AS n FROM terminals WHERE ${where}`),
      usageRecords: count(
        `SELECT COUNT(*) AS n FROM client_usage WHERE terminal_id IN (${selected})`,
      ),
      deliveries: count(
        `SELECT COUNT(*) AS n FROM hub_message_recipients WHERE client_id IN (${selected})`,
      ),
    };
    if (dryRun || summary.terminals === 0) return summary;
    this.db.exec("BEGIN");
    try {
      this.db.prepare(`DELETE FROM client_usage WHERE terminal_id IN (${selected})`).run(...params);
      this.db.prepare(`DELETE FROM terminals WHERE ${where}`).run(...params);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return summary;
  }

  private find(id: string): TerminalRow | undefined {
    return this.db.prepare("SELECT * FROM terminals WHERE id = ?").get(id) as
      | TerminalRow
      | undefined;
  }
}
