import type { HubDatabase } from "../store/database.js";
import type { TerminalStore } from "../store/terminals.js";
import type { UsageBatchInput, UsageQuery } from "./usageInput.js";
import { queryUsage } from "./usageQuery.js";

/** 本地请求事实的 Hub 投影；事务与版本比较共同防止重试重复计数。 */
export class ClientUsageStore {
  constructor(
    private readonly db: HubDatabase,
    private readonly terminals: TerminalStore,
  ) {}
  ingest(input: UsageBatchInput, peerAddress: string | null): void {
    this.db.exec("BEGIN");
    try {
      this.terminals.sync(input.terminal, peerAddress);
      const write = this.db
        .prepare(`INSERT INTO client_usage(terminal_id, event_id, revision, started_at, payload, platform, app_version)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(terminal_id, event_id) DO UPDATE SET
        revision = excluded.revision, started_at = excluded.started_at, payload = excluded.payload
        WHERE excluded.revision > client_usage.revision`);
      for (const event of input.events)
        write.run(
          input.terminal.id,
          event.eventId,
          event.revision,
          event.startedAt,
          JSON.stringify(event),
          input.terminal.platform,
          input.terminal.appVersion,
        );
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  query(input: UsageQuery) {
    return queryUsage(this.db, input);
  }
}
