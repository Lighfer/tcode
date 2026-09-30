import { randomUUID } from "node:crypto";
import type { HubDatabase } from "./database.js";
import type { ProviderPresetApiType, ProviderPresetInput } from "./providerPresetInput.js";

/** 管理员登记的推荐模型配置；Key 以明文保存，下发范围与风险见 hub.spec.md「推荐模型配置」。 */
interface ProviderPreset {
  id: string;
  name: string;
  apiType: ProviderPresetApiType;
  baseUrl: string;
  apiKey: string | null;
  modelIds: string[];
  defaultModelId: string;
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
  created_at: number;
  updated_at: number;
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 客户端接口的输出：含 Key 明文，只有客户端首次自动配置需要。 */
export function toClientPreset(preset: ProviderPreset) {
  return {
    id: preset.id,
    name: preset.name,
    apiType: preset.apiType,
    baseUrl: preset.baseUrl,
    apiKey: preset.apiKey,
    modelIds: preset.modelIds,
    defaultModelId: preset.defaultModelId,
  };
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
    apiKeyHint: describeKeyHint(preset.apiKey),
    createdAt: preset.createdAt,
    updatedAt: preset.updatedAt,
  };
}

export class ProviderPresetStore {
  constructor(private readonly db: HubDatabase) {}

  /** 按创建先后排序：第一项是客户端首次自动配置时验证连通性的供应商。 */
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
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO provider_presets
           (id, name, api_type, base_url, api_key, model_ids, default_model_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      );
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
      updatedAt: Date.now(),
    };
    this.db
      .prepare(
        `UPDATE provider_presets
         SET name = ?, api_type = ?, base_url = ?, api_key = ?, model_ids = ?,
             default_model_id = ?, updated_at = ?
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
        id,
      );
    return updated;
  }

  remove(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM provider_presets WHERE id = ?").run(id).changes) > 0;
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
