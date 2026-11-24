import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type HubDatabase = DatabaseSync;

/**
 * 按顺序执行的结构迁移，下标 + 1 即 user_version。
 * 只允许追加新条目，已发布的迁移不得改写。
 */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE client_scenes (
     namespace TEXT NOT NULL,
     scene TEXT NOT NULL,
     options TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (namespace, scene)
   );`,
  `CREATE TABLE plugins (
     name TEXT PRIMARY KEY,
     version TEXT NOT NULL,
     sha256 TEXT NOT NULL,
     size INTEGER NOT NULL,
     archive_path TEXT,
     category TEXT,
     listing TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );`,
  `CREATE TABLE shares (
     id TEXT PRIMARY KEY,
     code TEXT NOT NULL UNIQUE,
     owner_id TEXT NOT NULL,
     client_request_id TEXT NOT NULL,
     title TEXT NOT NULL,
     access_mode TEXT NOT NULL,
     payload_sha256 TEXT NOT NULL,
     artifact_count INTEGER NOT NULL,
     status TEXT NOT NULL,
     rows_json TEXT,
     projection_sha256 TEXT,
     artifact_set_sha256 TEXT,
     created_at INTEGER NOT NULL,
     confirmed_at INTEGER,
     expires_at INTEGER NOT NULL,
     UNIQUE (owner_id, client_request_id)
   );
   CREATE INDEX shares_expires_at ON shares (expires_at);
   CREATE TABLE share_artifacts (
     share_id TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
     artifact_id TEXT NOT NULL,
     size_bytes INTEGER NOT NULL,
     descriptor_json TEXT NOT NULL,
     PRIMARY KEY (share_id, artifact_id)
   );`,
  `CREATE TABLE provider_presets (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     api_type TEXT NOT NULL,
     base_url TEXT NOT NULL,
     api_key TEXT,
     model_ids TEXT NOT NULL,
     default_model_id TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE UNIQUE INDEX provider_presets_name ON provider_presets (name COLLATE NOCASE);`,
  `CREATE TABLE hub_control_state (
     singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
     instance_id TEXT NOT NULL,
     model_revision INTEGER NOT NULL CHECK (model_revision >= 0)
   );`,
  `CREATE TABLE terminals (
     id TEXT PRIMARY KEY,
     credential_digest TEXT NOT NULL,
     platform TEXT NOT NULL,
     os_version TEXT NOT NULL,
     architecture TEXT NOT NULL,
     app_version TEXT NOT NULL,
     ip_address TEXT,
     model_instance_id TEXT,
     model_revision INTEGER,
     first_seen_at INTEGER NOT NULL,
     last_seen_at INTEGER NOT NULL
   );
   CREATE INDEX terminals_last_seen_at ON terminals (last_seen_at);`,
  `CREATE TABLE hub_messages (
     sequence INTEGER PRIMARY KEY AUTOINCREMENT,
     id TEXT NOT NULL UNIQUE,
     request_id TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL,
     body TEXT NOT NULL,
     target_json TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL
   );
   CREATE TABLE hub_message_recipients (
     message_id TEXT NOT NULL REFERENCES hub_messages (id) ON DELETE CASCADE,
     client_id TEXT NOT NULL REFERENCES terminals (id) ON DELETE CASCADE,
     acknowledged_at INTEGER,
     PRIMARY KEY (message_id, client_id)
   );
   CREATE INDEX hub_message_recipients_client ON hub_message_recipients (client_id, acknowledged_at);`,
  `ALTER TABLE provider_presets ADD COLUMN model_settings TEXT NOT NULL DEFAULT '{}';`,
  `CREATE TABLE admin_sessions (
     session_digest TEXT PRIMARY KEY, token_digest TEXT NOT NULL, created_at INTEGER NOT NULL
   );
   CREATE TABLE client_usage (
     terminal_id TEXT NOT NULL REFERENCES terminals(id), event_id TEXT NOT NULL,
     revision INTEGER NOT NULL, started_at INTEGER NOT NULL, payload TEXT NOT NULL,
     platform TEXT NOT NULL, app_version TEXT NOT NULL,
     PRIMARY KEY(terminal_id, event_id)
   );
   CREATE INDEX client_usage_started ON client_usage(started_at, terminal_id);`,
  // 仅追加分享静态快照列；旧分享保持空值，原始 rows 和摘要不重新计算。
  `ALTER TABLE shares ADD COLUMN content_blocks_json TEXT;
   ALTER TABLE shares ADD COLUMN content_blocks_sha256 TEXT;`,
  // 只保留真实 Computer Use 两版本，现有 plugins 当前记录及其他业务数据不重写。
  `CREATE TABLE computer_use_versions (
     version TEXT PRIMARY KEY CHECK (version IN ('0.6.5', '0.6.6')),
     sha256 TEXT NOT NULL UNIQUE,
     record_json TEXT NOT NULL,
     compatibility_json TEXT NOT NULL
   );`,
  // 版本白名单由发布校验代码单一持有，表里的 CHECK 只会让每个新版本都要改结构（0.6.7 即被它拒绝）。
  // 重建为无 CHECK 的同构表并带走既有记录；该表没有外键引用，重建不影响其他数据。
  `CREATE TABLE computer_use_versions_next (
     version TEXT PRIMARY KEY,
     sha256 TEXT NOT NULL UNIQUE,
     record_json TEXT NOT NULL,
     compatibility_json TEXT NOT NULL
   );
   INSERT INTO computer_use_versions_next (version, sha256, record_json, compatibility_json)
     SELECT version, sha256, record_json, compatibility_json FROM computer_use_versions;
   DROP TABLE computer_use_versions;
   ALTER TABLE computer_use_versions_next RENAME TO computer_use_versions;`,
  // 用量按北京自然日汇总（规则与依据见 hub.spec.md「用量汇总与明细保留」）：
  // 一行是「日期、终端、平台、版本、供应商、模型」的一个组合在当天的累计，统计查询只读这张表；
  // 明细表 client_usage 保留，负责去重、revision 更新与清理保留期。
  // 下面的回填按同样的日界与维度，从现有明细一次汇总；之后的写入由 usage/usageRollup.ts 在同一事务里维护。
  // 平台与版本是明细行上的值（事件首次入库时所属终端的值），回填与后续维护保持这一口径。
  `CREATE TABLE usage_daily (
     day TEXT NOT NULL,
     terminal_id TEXT NOT NULL REFERENCES terminals(id),
     platform TEXT NOT NULL,
     app_version TEXT NOT NULL,
     provider_id TEXT NOT NULL,
     model_id TEXT NOT NULL,
     request_count INTEGER NOT NULL,
     success_count INTEGER NOT NULL,
     error_count INTEGER NOT NULL,
     cancelled_count INTEGER NOT NULL,
     input_tokens INTEGER NOT NULL,
     output_tokens INTEGER NOT NULL,
     reasoning_tokens INTEGER NOT NULL,
     cache_read_tokens INTEGER NOT NULL,
     cache_write_tokens INTEGER NOT NULL,
     total_tokens INTEGER NOT NULL,
     duration_ms INTEGER NOT NULL,
     retry_count INTEGER NOT NULL,
     ttft_count INTEGER NOT NULL,
     ttft_sum INTEGER NOT NULL,
     PRIMARY KEY (day, terminal_id, platform, app_version, provider_id, model_id)
   ) WITHOUT ROWID;
   INSERT INTO usage_daily (
     day, terminal_id, platform, app_version, provider_id, model_id,
     request_count, success_count, error_count, cancelled_count,
     input_tokens, output_tokens, reasoning_tokens, cache_read_tokens, cache_write_tokens,
     total_tokens, duration_ms, retry_count, ttft_count, ttft_sum
   )
   SELECT
     strftime('%Y-%m-%d', started_at / 1000, 'unixepoch', '+8 hours'),
     terminal_id, platform, app_version,
     json_extract(payload, '$.providerId'), json_extract(payload, '$.modelId'),
     COUNT(*),
     COALESCE(SUM(json_extract(payload, '$.status') = 'completed'), 0),
     COALESCE(SUM(json_extract(payload, '$.status') = 'error'), 0),
     COALESCE(SUM(json_extract(payload, '$.status') = 'cancelled'), 0),
     COALESCE(SUM(json_extract(payload, '$.inputTokens')), 0),
     COALESCE(SUM(json_extract(payload, '$.outputTokens')), 0),
     COALESCE(SUM(json_extract(payload, '$.reasoningTokens')), 0),
     COALESCE(SUM(json_extract(payload, '$.cacheReadTokens')), 0),
     COALESCE(SUM(json_extract(payload, '$.cacheWriteTokens')), 0),
     COALESCE(SUM(json_extract(payload, '$.totalTokens')), 0),
     COALESCE(SUM(json_extract(payload, '$.durationMs')), 0),
     COALESCE(SUM(json_extract(payload, '$.retryCount')), 0),
     COALESCE(SUM(json_extract(payload, '$.timeToFirstTokenMs') IS NOT NULL), 0),
     COALESCE(SUM(json_extract(payload, '$.timeToFirstTokenMs')), 0)
   FROM client_usage
   GROUP BY 1, 2, 3, 4, 5, 6;
   CREATE INDEX usage_daily_terminal ON usage_daily(terminal_id);
   CREATE INDEX usage_daily_provider_model ON usage_daily(provider_id, model_id);
   CREATE INDEX usage_daily_version ON usage_daily(app_version);`,
  // 分享追加创建时的发布者连接 IP，管理页据此显示人名标签（规则见 hub.spec.md「会话分享」的「发布者来源」）。
  // 只存 IP、不存人名；升级前的分享保持空值，不回填。
  `ALTER TABLE shares ADD COLUMN publisher_ip TEXT;`,
  // 分享有效期选择、来源会话跳转与设备自助管理（/shares/mine*）：
  // - ttl_ms 记录准备时选定的自定义时长（未指定为空，确认时回退默认有效期）；
  // - source_session_id 记录来源会话 ID（仅在 /shares/mine 返回）；
  // - revoked_at 记录软撤销时间戳（空表示生效中，允许恢复；删除时连同附件目录一起清除）；
  // - shares_owner_mine 覆盖 /shares/mine 分页查询所需全部列，避免触碰 rows_json 溢出页或临时排序。
  `ALTER TABLE shares ADD COLUMN ttl_ms INTEGER;
   ALTER TABLE shares ADD COLUMN source_session_id TEXT;
   ALTER TABLE shares ADD COLUMN revoked_at INTEGER;
   CREATE INDEX shares_owner_mine ON shares (
     owner_id,
     status,
     confirmed_at DESC,
     id DESC,
     expires_at,
     code,
     title,
     access_mode,
     revoked_at,
     source_session_id
   );`,
];

function migrate(db: HubDatabase): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
  const current = row?.user_version ?? 0;
  if (current > MIGRATIONS.length) {
    throw new Error(
      `数据库版本 ${current} 高于当前程序支持的版本 ${MIGRATIONS.length}，请升级 Hub`,
    );
  }
  for (let version = current; version < MIGRATIONS.length; version += 1) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

export function openDatabase(databasePath: string): HubDatabase {
  mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  try {
    // WAL 模式下 synchronous=NORMAL 只在检查点同步 WAL，提交不再逐次 fsync；Hub 是单进程同步写入，
    // 心跳与用量上报的提交频繁，逐次 fsync 是最大的同步等待。进程崩溃不丢已提交数据，
    // 整机断电只可能丢失尚未写回磁盘的最近提交，数据库保持一致（见 hub.spec.md「数据库」）。
    db.exec(
      "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
    );
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
