import type { HubModelSettings } from "@tcode/shared/hub-model-settings";
import { useState } from "react";
import type { ProviderPresetApiType, ProviderPresetEntry } from "../../api/types.js";
import {
  addModels,
  changeApiType,
  emptyPresetForm,
  formFromConnection,
  formFromPreset,
  isValidModelId,
  removeModel,
  setModelSettings,
  type DefaultThinkingOf,
  type PresetFormValues,
} from "../../lib/presetForm.js";

/** 访问密钥的处理方式：沿用已保存的、设置新的、不使用密钥。 */
export type KeyAction = "keep" | "replace" | "clear";

/** 能定位到具体字段的校验失败显示在该字段下方，其余原因显示在抽屉顶部。 */
export type PresetField = "baseUrl" | "apiKey";

interface PresetProblem {
  field?: PresetField;
  text: string;
}

/** 一次添加模型的结果：成功数、被拒绝的无效 ID 数、因数量上限没有加入的数量。 */
interface AddResult {
  added: number;
  invalid: number;
  limited: number;
}

/**
 * 模型配置编辑抽屉的草稿：表单值、密钥处理方式、当前正在编辑参数的模型与校验提示。
 * 任何编辑都会清掉上一次的校验提示，提交时重新校验。
 * `defaultThinkingOf` 决定新加入草稿的模型（添加、复制连接）以及更换接口类型后被清除思考写法的模型
 * 的默认思考；打开已保存的配置时不会套用，已保存的参数保持原样。
 */
export function usePresetDraft(
  preset: ProviderPresetEntry | null,
  defaultThinkingOf?: DefaultThinkingOf,
) {
  const [values, setValues] = useState<PresetFormValues>(() =>
    preset ? formFromPreset(preset) : emptyPresetForm(),
  );
  const [keyAction, setKeyActionState] = useState<KeyAction>(preset?.hasApiKey ? "keep" : "clear");
  const [pickedId, setPickedId] = useState("");
  const [problem, setProblem] = useState<PresetProblem | null>(null);

  // 被选中的模型已被移除时，回到默认模型（没有则第一个），不需要额外的同步状态。
  const selectedId = values.modelIds.includes(pickedId)
    ? pickedId
    : values.defaultModelId || values.modelIds[0] || "";

  const replace = (next: PresetFormValues) => {
    setProblem(null);
    setValues(next);
  };

  return {
    values,
    keyAction,
    selectedId,
    problem,
    setProblem,
    select: setPickedId,
    update: (partial: Partial<PresetFormValues>) => replace({ ...values, ...partial }),
    setKeyAction: (action: KeyAction) => {
      setKeyActionState(action);
      replace({ ...values, apiKey: "" });
    },
    /** 返回是否清除了已有的思考与输出长度写法，供界面提示。 */
    changeApiType: (apiType: ProviderPresetApiType): boolean => {
      const next = changeApiType(values, apiType, defaultThinkingOf);
      replace(next.values);
      return next.reset;
    },
    copyConnection: (source: ProviderPresetEntry) => {
      setKeyActionState("clear");
      setPickedId("");
      replace(formFromConnection(source, defaultThinkingOf));
    },
    addModels: (modelIds: readonly string[]): AddResult => {
      const valid = modelIds.map((id) => id.trim()).filter(isValidModelId);
      const fresh = [...new Set(valid)].filter((id) => !values.modelIds.includes(id));
      const next = addModels(values, fresh, defaultThinkingOf);
      const added = next.modelIds.length - values.modelIds.length;
      if (added > 0) setPickedId(fresh[0]!);
      replace(next);
      return { added, invalid: modelIds.length - valid.length, limited: fresh.length - added };
    },
    removeModel: (modelId: string) => replace(removeModel(values, modelId)),
    setDefault: (modelId: string) => replace({ ...values, defaultModelId: modelId }),
    setSettings: (modelId: string, settings: HubModelSettings) =>
      replace(setModelSettings(values, modelId, settings)),
  };
}

export type PresetDraftState = ReturnType<typeof usePresetDraft>;
