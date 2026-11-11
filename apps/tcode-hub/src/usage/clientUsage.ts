import type { StatementSync } from "node:sqlite";
import type { HubUsageEvent } from "@tcode/shared";
import { yieldToEventLoop } from "../eventLoop.js";
import { logWarnThrottled } from "../logger.js";
import type { HubDatabase } from "../store/database.js";
import type { TerminalStore } from "../store/terminals.js";
import type { UsageBatchInput, UsageQuery } from "./usageInput.js";
import { queryUsage } from "./usageQuery.js";
import { UsageRollup, usageDailyKey } from "./usageRollup.js";

const DAY_MS = 86_400_000;
/** 清理用量明细时单批删除的行数；一批占用事件循环数十毫秒，批间让出事件循环。 */
export const USAGE_PRUNE_BATCH_ROWS = 500;
/** 同一终端的「事件早于保留期被忽略」警告的合并间隔。 */
const RETENTION_SKIP_WARNING_INTERVAL_MS = 60_000;

interface ClientUsageOptions {
  /** 明细保留天数；0 表示不清理，也不拒收旧事件。 */
  readonly retentionDays?: number;
  /** 当前时间（毫秒），仅供测试注入。 */
  readonly now?: () => number;
}

/** 一次保留期清理的结果；保留期未开启时 `cutoff` 为 null。 */
interface UsagePruneResult {
  readonly deleted: number;
  readonly cutoff: number | null;
}

interface StoredUsageRow {
  revision: number;
  payload: string;
  platform: string;
  app_version: string;
}

/**
 * 本地请求事实的 Hub 投影：明细表 client_usage 负责按 (终端, 事件) 去重与更新，
 * 按日汇总表 usage_daily 负责统计查询。一个批次的明细与汇总在同一事务里写入，
 * 事务与 revision 比较共同防止重试重复计数；规则见 hub.spec.md「用量汇总与明细保留」。
 */
export class ClientUsageStore {
  private readonly rollup: UsageRollup;
  private readonly insertDetail: StatementSync;
  private readonly selectDetail: StatementSync;
  private readonly updateDetail: StatementSync;
  private readonly retentionDays: number;
  private readonly now: () => number;

  constructor(
    private readonly db: HubDatabase,
    private readonly terminals: TerminalStore,
    options: ClientUsageOptions = {},
  ) {
    this.retentionDays = options.retentionDays ?? 0;
    this.now = options.now ?? Date.now;
    this.rollup = new UsageRollup(db);
    this.insertDetail = db.prepare(
      `INSERT INTO client_usage(terminal_id, event_id, revision, started_at, payload, platform, app_version)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(terminal_id, event_id) DO NOTHING`,
    );
    this.selectDetail = db.prepare(
      "SELECT revision, payload, platform, app_version FROM client_usage WHERE terminal_id = ? AND event_id = ?",
    );
    // 平台与版本沿用首次写入时的值，因此更新语句不改这两列。
    this.updateDetail = db.prepare(
      "UPDATE client_usage SET revision = ?, started_at = ?, payload = ? WHERE terminal_id = ? AND event_id = ?",
    );
  }

  /**
   * 在一个事务里登记终端并写入整批事件，任何一步失败整批回滚。
   * 开启保留期后，早于截止时间的事件被忽略：它们的明细可能已被清理，无法去重，接纳会让汇总重复累计。
   */
  ingest(input: UsageBatchInput, peerAddress: string | null): void {
    const cutoff = this.retentionCutoff();
    let ignored = 0;
    this.db.exec("BEGIN");
    try {
      this.terminals.sync(input.terminal, peerAddress);
      for (const event of input.events) {
        if (cutoff !== null && event.startedAt < cutoff) {
          ignored += 1;
          continue;
        }
        this.writeEvent(input.terminal, event);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    if (ignored > 0 && cutoff !== null) {
      logWarnThrottled(
        `usage-retention-skip:${input.terminal.id}`,
        `终端 ${input.terminal.id} 上报的 ${ignored} 条用量记录早于保留期截止时间 ${new Date(cutoff).toISOString()}` +
          `（保留 ${this.retentionDays} 天），已忽略`,
        RETENTION_SKIP_WARNING_INTERVAL_MS,
        this.now(),
      );
    }
  }

  query(input: UsageQuery) {
    return queryUsage(this.db, input);
  }

  /** 明细保留期的截止时间（毫秒）；保留期未开启时为 null。 */
  retentionCutoff(now: number = this.now()): number | null {
    return this.retentionDays > 0 ? now - this.retentionDays * DAY_MS : null;
  }

  /**
   * 按批删除 `started_at` 早于保留期截止时间的明细，批间让出事件循环；只删明细，汇总不变。
   * `shouldContinue` 返回 false 时在批边界停止（Hub 关闭时用）。保留期未开启时什么也不做。
   */
  async pruneExpired(shouldContinue: () => boolean = () => true): Promise<UsagePruneResult> {
    const cutoff = this.retentionCutoff();
    if (cutoff === null) return { deleted: 0, cutoff };
    const deleteBatch = this.db.prepare(
      "DELETE FROM client_usage WHERE rowid IN (SELECT rowid FROM client_usage WHERE started_at < ? LIMIT ?)",
    );
    let deleted = 0;
    while (shouldContinue()) {
      const { changes } = deleteBatch.run(cutoff, USAGE_PRUNE_BATCH_ROWS);
      deleted += Number(changes);
      // 不足一批说明过期明细已删完；刚好整批时再试一次，空批结束循环。
      if (Number(changes) < USAGE_PRUNE_BATCH_ROWS) break;
      await yieldToEventLoop();
    }
    return { deleted, cutoff };
  }

  /**
   * 写入一条事件并维护汇总：
   * 新事件累加到所属汇总行；revision 更高的重复事件覆盖明细，汇总扣掉旧值、加上新值；
   * revision 相同或更低的重复事件忽略。
   */
  private writeEvent(terminal: UsageBatchInput["terminal"], event: HubUsageEvent): void {
    const inserted = this.insertDetail.run(
      terminal.id,
      event.eventId,
      event.revision,
      event.startedAt,
      JSON.stringify(event),
      terminal.platform,
      terminal.appVersion,
    );
    if (Number(inserted.changes) === 1) {
      this.rollup.add(
        usageDailyKey(event, terminal.id, terminal.platform, terminal.appVersion),
        event,
      );
      return;
    }

    const stored = this.selectDetail.get(terminal.id, event.eventId) as unknown as
      | StoredUsageRow
      | undefined;
    if (!stored) {
      throw new Error(
        `用量明细写入既没有新增也没有找到已有记录：终端 ${terminal.id}，事件 ${event.eventId}`,
      );
    }
    if (event.revision <= stored.revision) return;

    // payload 在入库时已通过 hubUsageEventSchema 校验，且该结构自引入以来没有变过，可直接还原旧值。
    const previous = JSON.parse(stored.payload) as HubUsageEvent;
    const previousKey = usageDailyKey(previous, terminal.id, stored.platform, stored.app_version);
    this.rollup.subtract(previousKey, previous);
    this.rollup.add(usageDailyKey(event, terminal.id, stored.platform, stored.app_version), event);
    // 事件的日期、供应商或模型变化会换汇总行：旧行扣减后归零就删除；新旧同行时请求数不为零，这一步不做任何事。
    this.rollup.removeIfEmpty(previousKey);
    this.updateDetail.run(
      event.revision,
      event.startedAt,
      JSON.stringify(event),
      terminal.id,
      event.eventId,
    );
  }
}
