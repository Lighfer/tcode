import type { HubDatabase } from "./database.js";
import { SceneValidationError, validateConsumedScenes } from "./sceneInput.js";
export { SceneValidationError } from "./sceneInput.js";

/** 已知场景校验消费者契约；历史未知场景仍保留原始选项。 */
export interface SceneConfig {
  namespace: string;
  scene: string;
  options: Record<string, unknown>;
  created_at?: number;
  updated_at?: number;
}
export class SceneConflictError extends Error {}
export interface SaveSceneItemInput {
  scene: SceneConfig;
  previous: { namespace: string; scene: string } | null;
  expectedUpdatedAt: number | null;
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
    throw new SceneValidationError('场景配置必须是数组，或形如 {"data": [...]} 的接口响应');
  }
  const firstIndexByKey = new Map<string, number>();
  const scenes = list.map((item, index) => {
    const scene = item as Partial<SceneConfig> | null;
    if (
      typeof scene?.namespace !== "string" ||
      typeof scene.scene !== "string" ||
      typeof scene.options !== "object" ||
      scene.options === null ||
      Array.isArray(scene.options)
    ) {
      throw new SceneValidationError(`第 ${index + 1} 项场景配置缺少 namespace、scene 或 options`);
    }
    // namespace + scene 是主键，重复项会在写入时违反唯一约束，这里提前给出可读的原因。
    const key = JSON.stringify([scene.namespace, scene.scene]);
    const firstIndex = firstIndexByKey.get(key);
    if (firstIndex !== undefined) {
      throw new SceneValidationError(
        `第 ${index + 1} 项与第 ${firstIndex + 1} 项的 namespace、scene 重复: ${scene.namespace} / ${scene.scene}`,
      );
    }
    firstIndexByKey.set(key, index);
    return { namespace: scene.namespace, scene: scene.scene, options: scene.options };
  });
  validateConsumedScenes(scenes);
  return scenes;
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

  /** 单条编辑只能覆盖已读取的版本；事务内重新校验当前列表，不用客户端旧列表覆盖他人修改。 */
  saveItem(input: SaveSceneItemInput): SceneConfig {
    this.db.exec("BEGIN");
    try {
      const current = this.list();
      const original = input.previous
        ? current.find(
            (item) =>
              item.namespace === input.previous!.namespace && item.scene === input.previous!.scene,
          )
        : undefined;
      if (
        input.previous
          ? !original || original.updated_at !== input.expectedUpdatedAt
          : input.expectedUpdatedAt !== null
      )
        throw new SceneConflictError("场景已被修改或删除，请刷新后核对草稿");
      const [next] = parseSceneConfigs([input.scene]);
      if (!next) throw new SceneValidationError("场景配置不能为空");
      const remaining = current.filter((item) => item !== original);
      if (remaining.some((item) => item.namespace === next.namespace && item.scene === next.scene))
        throw new SceneConflictError("目标场景已经存在，请使用不同名称或编辑既有场景");
      parseSceneConfigs([...remaining, next]);
      const now = Math.max(Date.now(), (original?.updated_at ?? 0) + 1);
      if (original)
        this.db
          .prepare("DELETE FROM client_scenes WHERE namespace = ? AND scene = ?")
          .run(original.namespace, original.scene);
      this.db
        .prepare(
          "INSERT INTO client_scenes (namespace, scene, options, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          next.namespace,
          next.scene,
          JSON.stringify(next.options),
          original?.created_at ?? now,
          now,
        );
      this.db.exec("COMMIT");
      return { ...next, created_at: original?.created_at ?? now, updated_at: now };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  removeItem(namespace: string, scene: string, expectedUpdatedAt: number): boolean {
    const row = this.db
      .prepare("SELECT updated_at FROM client_scenes WHERE namespace = ? AND scene = ?")
      .get(namespace, scene) as { updated_at: number } | undefined;
    if (!row) return false;
    if (row.updated_at !== expectedUpdatedAt)
      throw new SceneConflictError("场景已被修改，请刷新后再删除");
    return (
      Number(
        this.db
          .prepare("DELETE FROM client_scenes WHERE namespace = ? AND scene = ? AND updated_at = ?")
          .run(namespace, scene, expectedUpdatedAt).changes,
      ) > 0
    );
  }

  /** 以导入内容整体替换现有场景，保证导入结果与来源文件一致。 */
  replaceAll(scenes: readonly SceneConfig[]): void {
    parseSceneConfigs(scenes);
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
