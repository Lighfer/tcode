import type { ProviderPresetApiType, ProviderPresetEntry } from "../api/types.js";
import { type PresetFormValues } from "./presetForm.js";

export interface ModelChoice {
  id: string;
  source: "configured";
}
export interface ConnectionChoice {
  id: string;
  source: "configured";
  name: string;
  apiType: ProviderPresetApiType;
  baseUrl: string;
  modelIds: string[];
  defaultModelId: string;
}

/** 连接选择只携带可公开的初值；已保存密钥不进入表单选择数据。 */
export function collectConnectionChoices(
  presets: readonly Pick<
    ProviderPresetEntry,
    "id" | "name" | "apiType" | "baseUrl" | "modelIds" | "defaultModelId"
  >[],
): ConnectionChoice[] {
  const result: ConnectionChoice[] = presets.map((preset) => ({
    id: "configured:" + preset.id,
    source: "configured",
    name: preset.name,
    apiType: preset.apiType,
    baseUrl: preset.baseUrl,
    modelIds: [...preset.modelIds],
    defaultModelId: preset.defaultModelId,
  }));
  return result;
}

/** 选择项只读取已登记信息，不因打开表单而查询用户的模型接口。 */
export function collectModelChoices(
  presets: readonly Pick<ProviderPresetEntry, "modelIds">[],
): ModelChoice[] {
  const choices = new Map<string, ModelChoice>();
  const add = (value: unknown, source: ModelChoice["source"]) => {
    if (typeof value !== "string" || !value.trim() || /[\s,]/.test(value)) return;
    const id = value.trim();
    if (!choices.has(id)) choices.set(id, { id, source });
  };
  for (const preset of presets) for (const id of preset.modelIds) add(id, "configured");
  return [...choices.values()];
}

export function selectPresetModels(
  values: PresetFormValues,
  modelIds: readonly string[],
): PresetFormValues {
  const selected = [...new Set(modelIds.map((id) => id.trim()).filter(Boolean))];
  return {
    ...values,
    modelIdsText: selected.join("\n"),
    defaultModelId: selected.includes(values.defaultModelId)
      ? values.defaultModelId
      : (selected[0] ?? ""),
  };
}
