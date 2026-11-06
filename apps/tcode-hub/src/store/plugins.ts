import type { HubDatabase } from "./database.js";
import type { ComputerUseCompatibility } from "../computerUseTypes.js";

/** 插件在市场清单中的展示字段，发布时从插件清单抽取后原样落库。 */
export type PluginListing = Record<string, unknown>;

export interface PluginRecord {
  name: string;
  version: string;
  sha256: string;
  size: number;
  /** 压缩包内的插件目录；为空表示由客户端按压缩包结构自行定位。 */
  archivePath: string | null;
  category: string | null;
  listing: PluginListing;
  createdAt: number;
  updatedAt: number;
}

interface PluginRow {
  name: string;
  version: string;
  sha256: string;
  size: number;
  archive_path: string | null;
  category: string | null;
  listing: string;
  created_at: number;
  updated_at: number;
}

function toRecord(row: PluginRow): PluginRecord {
  return {
    name: row.name,
    version: row.version,
    sha256: row.sha256,
    size: row.size,
    archivePath: row.archive_path,
    category: row.category,
    listing: JSON.parse(row.listing) as PluginListing,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class PluginStore {
  constructor(private readonly db: HubDatabase) {}

  list(): PluginRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM plugins ORDER BY name")
      .all() as unknown as PluginRow[];
    return rows.map(toRecord);
  }

  get(name: string): PluginRecord | undefined {
    const row = this.db.prepare("SELECT * FROM plugins WHERE name = ?").get(name) as
      | PluginRow
      | undefined;
    return row ? toRecord(row) : undefined;
  }

  /** 同名发布视为版本更新：保留首次发布时间，其余字段整体替换。 */
  upsert(record: Omit<PluginRecord, "createdAt" | "updatedAt">): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO plugins (name, version, sha256, size, archive_path, category, listing, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           version = excluded.version,
           sha256 = excluded.sha256,
           size = excluded.size,
           archive_path = excluded.archive_path,
           category = excluded.category,
           listing = excluded.listing,
           updated_at = excluded.updated_at`,
      )
      .run(
        record.name,
        record.version,
        record.sha256,
        record.size,
        record.archivePath,
        record.category,
        JSON.stringify(record.listing),
        now,
        now,
      );
  }

  remove(name: string): boolean {
    if (name === "computer-use") this.db.prepare("DELETE FROM computer_use_versions").run();
    return Number(this.db.prepare("DELETE FROM plugins WHERE name = ?").run(name).changes) > 0;
  }

  /** 兼容历史只在受校验发布路径写入，同版本不同字节拒绝。 */
  rememberComputerUse(record: PluginRecord, compatibility: ComputerUseCompatibility): void {
    const existing = this.getComputerUseVersion(record.version);
    if (existing && existing.sha256 !== record.sha256)
      throw new Error("Computer Use 同版本不同字节不能替换已登记分发包");
    this.db
      .prepare(`INSERT INTO computer_use_versions (version, sha256, record_json, compatibility_json)
      VALUES (?, ?, ?, ?) ON CONFLICT(version) DO UPDATE SET
      record_json = excluded.record_json, compatibility_json = excluded.compatibility_json`)
      .run(record.version, record.sha256, JSON.stringify(record), JSON.stringify(compatibility));
  }

  getComputerUseVersion(version: string): PluginRecord | undefined {
    const row = this.db
      .prepare("SELECT record_json FROM computer_use_versions WHERE version = ?")
      .get(version) as { record_json: string } | undefined;
    return row ? (JSON.parse(row.record_json) as PluginRecord) : undefined;
  }

  computerUseVersions(): PluginRecord[] {
    const rows = this.db
      .prepare("SELECT record_json FROM computer_use_versions ORDER BY version")
      .all() as unknown as { record_json: string }[];
    return rows.map((row) => JSON.parse(row.record_json) as PluginRecord);
  }

  /** 下载仍按登记的内容地址查找，能力头不参与授权。 */
  getArchive(name: string, sha256: string): PluginRecord | undefined {
    const current = this.get(name);
    if (current?.sha256 === sha256) return current;
    return name === "computer-use"
      ? this.computerUseVersions().find((item) => item.sha256 === sha256)
      : undefined;
  }
}
