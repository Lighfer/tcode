import { randomUUID } from "node:crypto";
import type { HubDatabase } from "./database.js";
import type { ProviderPresetApiType, ProviderPresetInput } from "./providerPresetInput.js";
import type { PresetModelSettings } from "./providerPresetInput.js";

/** 管理员登记的模型配置；Key 以明文保存，下发范围与风险见 hub.spec.md「模型配置」。 */
interface ProviderPreset {
  id: string;
  name: string;
  apiType: ProviderPresetApiType;
  baseUrl: string;
  apiKey: string | null;
  modelIds: string[];
  defaultModelId: string;
  modelSettings: Record<string, PresetModelSettings>;
  createdAt: number;
  updatedAt: number;
}

interface PresetRow {
  id: string;
  name: string;
  api_type: ProviderPresetApiType;
  base_url: string;
  api_key: string | null;
  model_ids: string;
  default_model_id: string;
  model_settings: string;
  created_at: number;
  updated_at: number;
}

/** 持久 Hub 身份与单调版本一起标识配置事实，不能用时间戳判断多次快速保存的先后。 */
interface ModelConfigStateRow {
  instance_id: string;
  model_revision: number;
}

export interface HubModelConfigSnapshot {
  readonly instanceId: string;
  readonly revision: number;
  readonly presets: readonly ReturnType<typeof toClientPreset>[];
}

/** 名称（不区分英文字母大小写）与已有配置重复。 */
export class ProviderPresetConflictError extends Error {
  constructor(name: string) {
    super(`已存在同名推荐配置：${name}`);
  }
}

/** Key 不少于该长度时，管理界面才展示末 4 位；更短的 Key 暴露末 4 位等于泄露大半。 */
const KEY_HINT_MIN_LENGTH = 12;
const KEY_HINT_VISIBLE_LENGTH = 4;
const KEY_HINT_MASK = "••••";

function toPreset(row: PresetRow): ProviderPreset {
  return {
    id: row.id,
    name: row.name,
    apiType: row.api_type,
    baseUrl: row.base_url,
    apiKey: row.api_key,
    modelIds: JSON.parse(row.model_ids) as string[],
    defaultModelId: row.default_model_id,
    modelSettings: JSON.parse(row.model_settings) as Record<string, PresetModelSettings>,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 客户端接口的输出：含共享Key，供现有安装级监督器持续同步。 */
export function toClientPreset(preset: ProviderPreset) {
  return {
    id: preset.id,
    name: preset.name,
    apiType: preset.apiType,
    baseUrl: preset.baseUrl,
    apiKey: preset.apiKey,
    modelIds: preset.modelIds,
    defaultModelId: preset.defaultModelId,
    ...(Object.keys(preset.modelSettings).length ? { modelSettings: preset.modelSettings } : {}),
  };
}

/** 0.0.6严格解码器不接受新增字段；旧接口与未声明能力的控制请求保持原形状。 */
export function toLegacyClientPreset(preset: ProviderPreset) {
  const { modelSettings: _settings, ...legacy } = toClientPreset(preset);
  return legacy;
}

function describeKeyHint(apiKey: string | null): string | null {
  if (apiKey === null) return null;
  if (apiKey.length < KEY_HINT_MIN_LENGTH) return KEY_HINT_MASK;
  return `${KEY_HINT_MASK}${apiKey.slice(-KEY_HINT_VISIBLE_LENGTH)}`;
}

/** 管理接口的输出：永不含 Key 明文，只给出是否已设置与脱敏提示。 */
export function toAdminPreset(preset: ProviderPreset) {
  return {
    id: preset.id,
    name: preset.name,
    apiType: preset.apiType,
    baseUrl: preset.baseUrl,
    modelIds: preset.modelIds,
    defaultModelId: preset.defaultModelId,
    hasApiKey: preset.apiKey !== null,
    ...(Object.keys(preset.modelSettings).length ? { modelSettings: preset.modelSettings } : {}),
    apiKeyHint: describeKeyHint(preset.apiKey),
    createdAt: preset.createdAt,
    updatedAt: preset.updatedAt,
  };
}

export class ProviderPresetStore {
  readonly #listeners = new Set<() => void>();

  constructor(private readonly db: HubDatabase) {
    this.db
      .prepare(
        "INSERT OR IGNORE INTO hub_control_state (singleton, instance_id, model_revision) VALUES (1, ?, 0)",
      )
      .run(randomUUID());
  }

  getSnapshot(): HubModelConfigSnapshot {
    const state = this.db
      .prepare("SELECT instance_id, model_revision FROM hub_control_state WHERE singleton = 1")
      .get() as unknown as ModelConfigStateRow;
    return {
      instanceId: state.instance_id,
      revision: state.model_revision,
      presets: this.list().map(toClientPreset),
    };
  }

  onDidChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 按创建先后排序，持续同步保留管理员维护的稳定配置ID。 */
  list(): ProviderPreset[] {
    const rows = this.db
      .prepare("SELECT * FROM provider_presets ORDER BY created_at, rowid")
      .all() as unknown as PresetRow[];
    return rows.map(toPreset);
  }

  count(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS total FROM provider_presets").get() as {
      total: number;
    };
    return row.total;
  }

  create(input: ProviderPresetInput): ProviderPreset {
    this.assertNameAvailable(input.name, null);
    const now = Date.now();
    const preset: ProviderPreset = {
      id: randomUUID(),
      name: input.name,
      apiType: input.apiType,
      baseUrl: input.baseUrl,
      apiKey: input.apiKey ?? null,
      modelIds: input.modelIds,
      defaultModelId: input.defaultModelId,
      modelSettings: input.modelSettings ?? {},
      createdAt: now,
      updatedAt: now,
    };
    this.commitChange(() => {
      this.db
        .prepare(
          `INSERT INTO provider_presets
           (id, name, api_type, base_url, api_key, model_ids, default_model_id, created_at, updated_at, model_settings)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          preset.id,
          preset.name,
          preset.apiType,
          preset.baseUrl,
          preset.apiKey,
          JSON.stringify(preset.modelIds),
          preset.defaultModelId,
          now,
          now,
          JSON.stringify(preset.modelSettings),
        );
    });
    return preset;
  }

  /** 整体替换字段，保留创建时间与排序；`input.apiKey` 为 `undefined` 时保持原 Key。不存在返回 `undefined`。 */
  update(id: string, input: ProviderPresetInput): ProviderPreset | undefined {
    const current = this.find(id);
    if (!current) return undefined;
    this.assertNameAvailable(input.name, id);
    const updated: ProviderPreset = {
      ...current,
      name: input.name,
      apiType: input.apiType,
      baseUrl: input.baseUrl,
      apiKey: input.apiKey === undefined ? current.apiKey : input.apiKey,
      modelIds: input.modelIds,
      defaultModelId: input.defaultModelId,
      modelSettings:
        input.modelSettings ??
        Object.fromEntries(
          input.modelIds.flatMap((modelId) =>
            Object.hasOwn(current.modelSettings, modelId)
              ? [[modelId, current.modelSettings[modelId]!]]
              : [],
          ),
        ),
      updatedAt: Date.now(),
    };
    // 相同内容的重试不是新事实，不能反复唤醒全部在线终端。
    if (
      current.name === updated.name &&
      current.apiType === updated.apiType &&
      current.baseUrl === updated.baseUrl &&
      current.apiKey === updated.apiKey &&
      current.defaultModelId === updated.defaultModelId &&
      JSON.stringify(current.modelIds) === JSON.stringify(updated.modelIds) &&
      JSON.stringify(current.modelSettings) === JSON.stringify(updated.modelSettings)
    ) {
      return current;
    }
    this.commitChange(() => {
      this.db
        .prepare(
          `UPDATE provider_presets
         SET name = ?, api_type = ?, base_url = ?, api_key = ?, model_ids = ?,
             default_model_id = ?, updated_at = ?, model_settings = ?
         WHERE id = ?`,
        )
        .run(
          updated.name,
          updated.apiType,
          updated.baseUrl,
          updated.apiKey,
          JSON.stringify(updated.modelIds),
          updated.defaultModelId,
          updated.updatedAt,
          JSON.stringify(updated.modelSettings),
          id,
        );
    });
    return updated;
  }

  remove(id: string): boolean {
    if (!this.find(id)) return false;
    this.commitChange(() => {
      this.db.prepare("DELETE FROM provider_presets WHERE id = ?").run(id);
    });
    return true;
  }

  private commitChange(write: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      write();
      this.db
        .prepare(
          "UPDATE hub_control_state SET model_revision = model_revision + 1 WHERE singleton = 1",
        )
        .run();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    // 持久提交先于唤醒控制请求；观察者失败不能把已成功的保存变成写入失败。
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch {
        // 下一次有界同步仍会读取已提交的完整快照。
      }
    }
  }

  private find(id: string): ProviderPreset | undefined {
    const row = this.db.prepare("SELECT * FROM provider_presets WHERE id = ?").get(id) as
      | PresetRow
      | undefined;
    return row ? toPreset(row) : undefined;
  }

  /** 预检给出可读的冲突原因；唯一索引是数据层面的最终约束。 */
  private assertNameAvailable(name: string, exceptId: string | null): void {
    const taken = this.db
      .prepare("SELECT id FROM provider_presets WHERE name = ? COLLATE NOCASE AND id IS NOT ?")
      .get(name, exceptId);
    if (taken) throw new ProviderPresetConflictError(name);
  }
}
