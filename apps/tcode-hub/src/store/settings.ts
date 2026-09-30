import type { HubDatabase } from "./database.js";

/** 以 JSON 文本保存的键值配置，供 CLI 写入、HTTP 层读取。 */
export class SettingsStore {
  constructor(private readonly db: HubDatabase) {}

  getJson<T>(key: string, fallback: T): T {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row ? (JSON.parse(row.value) as T) : fallback;
  }

  setJson(key: string, value: unknown): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), Date.now());
  }

  delete(key: string): boolean {
    return Number(this.db.prepare("DELETE FROM settings WHERE key = ?").run(key).changes) > 0;
  }
}
