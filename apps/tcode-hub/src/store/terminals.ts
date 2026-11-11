import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { SQLInputValue } from "node:sqlite";
import { yieldToEventLoop } from "../eventLoop.js";
import type { HubDatabase } from "./database.js";

export const TERMINAL_ONLINE_WINDOW_MS = 45_000;
const DAY_MS = 86_400_000;
/**
 * 删除终端时，用量明细与按日汇总行各自单批删除的行数。一批的删除本身约 30 到 80 毫秒（含索引维护），
 * 提交时触发的 WAL 检查点会再增加数十到数百毫秒，库越大越明显；批间让出事件循环，
 * 避免一次同步删除几万行阻塞所有请求。
 */
export const USAGE_DELETE_BATCH_ROWS = 500;
/**
 * 汇总表以完整主键存放、没有 rowid，用主键的行值匹配「该终端的一批行」：
 * 子查询走 usage_daily_terminal 索引取一批主键，外层按主键逐行删除。
 */
const DELETE_ROLLUP_BATCH_SQL = `DELETE FROM usage_daily
  WHERE (day, terminal_id, platform, app_version, provider_id, model_id) IN (
    SELECT day, terminal_id, platform, app_version, provider_id, model_id
    FROM usage_daily WHERE terminal_id = ? LIMIT ?
  )`;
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

interface TerminalStoreOptions {
  /** 终端登记总数上限；0 或缺省表示不限制。达到上限后只拒绝新的安装标识，已登记终端不受影响。 */
  readonly maxTerminals?: number;
}

export class TerminalInputError extends Error {}
/** 终端数量已达上限，拒绝登记新的安装标识；异常信息带上限与当前数量，便于管理员判断是否需要清理或调高。 */
export class TerminalCapacityError extends Error {
  constructor(
    readonly current: number,
    readonly limit: number,
  ) {
    super(
      `终端登记数量已达上限 ${limit}（当前 ${current}），不能登记新终端；请联系 Hub 管理员清理离线终端或调高 HUB_MAX_TERMINALS`,
    );
  }
}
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

/**
 * 最小终端登记：只保存明确的运维字段，凭据仅存摘要，IP 来自 HTTP 连接而非客户端载荷。
 * 删除与清理是唯一的异步写入路径：任务串行执行，批间让出事件循环，其余方法保持同步。
 */
export class TerminalStore {
  /** 删除与清理的串行队列；单个任务失败只影响它自己，后续任务照常执行。 */
  private removalQueue: Promise<unknown> = Promise.resolve();
  private readonly maxTerminals: number;

  constructor(
    private readonly db: HubDatabase,
    options: TerminalStoreOptions = {},
  ) {
    this.maxTerminals = options.maxTerminals ?? 0;
  }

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
    if (!current) this.assertCapacity();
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
   * 删除指定安装标识的离线终端及其用量明细；`dryRun` 只统计。不存在的标识跳过，含在线终端时整体拒绝（拒绝为 Promise 失败）。
   * 在线检查与选中终端在任务开始时同步完成，之后的分批删除不再重复检查。
   */
  removeByIds(
    ids: readonly string[],
    dryRun: boolean,
    now = Date.now(),
  ): Promise<TerminalRemovalSummary> {
    return this.serializeRemoval(() => {
      const unique = [...new Set(ids)];
      const placeholders = unique.map(() => "?").join(", ");
      const onlineIds = this.db
        .prepare(
          `SELECT id FROM terminals WHERE id IN (${placeholders}) AND last_seen_at >= ? ORDER BY id`,
        )
        .all(...unique, now - TERMINAL_ONLINE_WINDOW_MS) as { id: string }[];
      if (onlineIds.length > 0) throw new TerminalOnlineError(onlineIds.map((row) => row.id));
      return this.removeWhere(`id IN (${placeholders})`, unique, dryRun);
    });
  }

  /** 清理超过指定天数没有连接的终端；在线窗口只有 45 秒，选中范围天然不含在线终端。 */
  removeStale(
    offlineDays: number,
    dryRun: boolean,
    now = Date.now(),
  ): Promise<TerminalRemovalSummary> {
    return this.serializeRemoval(() =>
      this.removeWhere("last_seen_at < ?", [now - offlineDays * DAY_MS], dryRun),
    );
  }

  /** 把删除任务接到串行队列尾部：两次清理不交错，前一个任务失败也不阻塞后一个。 */
  private serializeRemoval<T>(task: () => Promise<T>): Promise<T> {
    const result = this.removalQueue.then(task);
    this.removalQueue = result.catch(() => undefined);
    return result;
  }

  /**
   * 选中的终端在开始时一次确定，之后逐个删除：先分批删除其用量明细，再分批删除其按日汇总行，每批一个事务，批间让出事件循环；
   * 终端行最后删除，因此中途失败或进程退出只留下「明细或汇总变少的终端」，不会留下没有终端的明细与汇总，重新执行即可继续。
   * 汇总行的数量与「日期 × 模型」的组合数相关，重度终端可达数千行，且每行要维护四棵 B 树；
   * 若全部放进删除终端行的最后一个事务，它的提交（含 WAL 检查点）会占用事件循环约一秒（本机实测），所以同样分批。
   * 消息送达记录由外键级联清理，消息本身保留。数量统计与选中条件相同，因此预览与实际删除一致。
   */
  private async removeWhere(
    where: string,
    params: SQLInputValue[],
    dryRun: boolean,
  ): Promise<TerminalRemovalSummary> {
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

    const ids = (this.db.prepare(`${selected} ORDER BY id`).all(...params) as { id: string }[]).map(
      (row) => row.id,
    );
    const deleteBatch = this.db.prepare(
      "DELETE FROM client_usage WHERE rowid IN (SELECT rowid FROM client_usage WHERE terminal_id = ? LIMIT ?)",
    );
    const deleteRollupBatch = this.db.prepare(DELETE_ROLLUP_BATCH_SQL);
    for (const id of ids) {
      for (const batch of [deleteBatch, deleteRollupBatch]) {
        for (;;) {
          const { changes } = batch.run(id, USAGE_DELETE_BATCH_ROWS);
          await yieldToEventLoop();
          // 不足一批说明该终端的这类行已删完；刚好整批时再试一次，空批结束循环。
          if (Number(changes) < USAGE_DELETE_BATCH_ROWS) break;
        }
      }
      this.deleteTerminalRow(id);
    }
    return summary;
  }

  /**
   * 在一个事务里删除批间新到的残留明细与汇总行，再删除终端行：明细与汇总都引用终端且没有级联，终端行必须最后删除。
   * 先删明细、后删汇总：进程在中途退出时，终端仍在，汇总至多多出已删明细对应的历史，不会留下「明细还在、汇总已被删」的状态
   * （那种状态下，同一事件的更高 revision 会因找不到汇总行而写入失败）。
   * 该终端在重新删除前再次上报已被删明细的事件会被当作新事件累加，重新执行同一删除即可清除。
   */
  private deleteTerminalRow(id: string): void {
    this.db.exec("BEGIN");
    try {
      this.db.prepare("DELETE FROM client_usage WHERE terminal_id = ?").run(id);
      this.db.prepare("DELETE FROM usage_daily WHERE terminal_id = ?").run(id);
      this.db.prepare("DELETE FROM terminals WHERE id = ?").run(id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** 只在登记新终端时检查；已登记终端的心跳不查数量，保持高频路径只有一次主键读取。 */
  private assertCapacity(): void {
    if (this.maxTerminals <= 0) return;
    const { total } = this.db.prepare("SELECT COUNT(*) AS total FROM terminals").get() as {
      total: number;
    };
    if (total >= this.maxTerminals) throw new TerminalCapacityError(total, this.maxTerminals);
  }

  private find(id: string): TerminalRow | undefined {
    return this.db.prepare("SELECT * FROM terminals WHERE id = ?").get(id) as
      | TerminalRow
      | undefined;
  }
}
