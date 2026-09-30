import type { HubDatabase } from "./database.js";

/** 场景配置只要求 namespace/scene 可作主键，其余内容原样透传给客户端。 */
interface SceneConfig {
  namespace: string;
  scene: string;
  options: Record<string, unknown>;
  created_at?: number;
  updated_at?: number;
}

interface SceneRow {
  namespace: string;
  scene: string;
  options: string;
  created_at: number;
  updated_at: number;
}

export function parseSceneConfigs(input: unknown): SceneConfig[] {
  const list = Array.isArray(input) ? input : (input as { data?: unknown } | null)?.data;
  if (!Array.isArray(list)) {
    throw new Error('场景配置必须是数组，或形如 {"data": [...]} 的接口响应');
  }
  const firstIndexByKey = new Map<string, number>();
  return list.map((item, index) => {
    const scene = item as Partial<SceneConfig> | null;
    if (
      typeof scene?.namespace !== "string" ||
      typeof scene.scene !== "string" ||
      typeof scene.options !== "object" ||
      scene.options === null ||
      Array.isArray(scene.options)
    ) {
      throw new Error(`第 ${index + 1} 项场景配置缺少 namespace、scene 或 options`);
    }
    // namespace + scene 是主键，重复项会在写入时违反唯一约束，这里提前给出可读的原因。
    const key = JSON.stringify([scene.namespace, scene.scene]);
    const firstIndex = firstIndexByKey.get(key);
    if (firstIndex !== undefined) {
      throw new Error(
        `第 ${index + 1} 项与第 ${firstIndex + 1} 项的 namespace、scene 重复: ${scene.namespace} / ${scene.scene}`,
      );
    }
    firstIndexByKey.set(key, index);
    return { namespace: scene.namespace, scene: scene.scene, options: scene.options };
  });
}

export class ScenesStore {
  constructor(private readonly db: HubDatabase) {}

  list(): SceneConfig[] {
    const rows = this.db
      .prepare("SELECT * FROM client_scenes ORDER BY namespace, scene")
      .all() as unknown as SceneRow[];
    return rows.map((row) => ({
      namespace: row.namespace,
      scene: row.scene,
      options: JSON.parse(row.options) as Record<string, unknown>,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
  }

  /** 以导入内容整体替换现有场景，保证导入结果与来源文件一致。 */
  replaceAll(scenes: readonly SceneConfig[]): void {
    const now = Date.now();
    const insert = this.db.prepare(
      `INSERT INTO client_scenes (namespace, scene, options, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    this.db.exec("BEGIN");
    try {
      this.db.exec("DELETE FROM client_scenes");
      for (const scene of scenes) {
        insert.run(scene.namespace, scene.scene, JSON.stringify(scene.options), now, now);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
