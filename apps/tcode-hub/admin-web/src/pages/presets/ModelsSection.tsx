import { FormSection } from "../../components/FormSection.js";
import { MAX_MODEL_COUNT } from "../../lib/presetForm.js";
import type { SuggestionGroup } from "../../lib/modelRules/suggestions.js";
import { ModelAddBox } from "./ModelAddBox.js";
import { ModelList, type ModelRowInfo } from "./ModelList.js";
import type { PresetDraftState } from "./usePresetDraft.js";

interface ModelsSectionProps {
  draft: PresetDraftState;
  suggestions: readonly SuggestionGroup[];
  info: ReadonlyMap<string, ModelRowInfo>;
  onAdd: (modelIds: string[]) => void;
}

/** 模型清单：添加模型、选择要编辑参数的模型、指定默认模型。 */
export function ModelsSection({ draft, suggestions, info, onAdd }: ModelsSectionProps) {
  const { values, selectedId } = draft;
  return (
    <FormSection
      title={`模型（${values.modelIds.length} / ${MAX_MODEL_COUNT}）`}
      hint="客户端使用此配置时可选择这些模型；点击一行即可调整该模型的参数。「默认」是客户端默认选中的模型。"
    >
      <ModelAddBox
        groups={suggestions}
        disabled={values.modelIds.length >= MAX_MODEL_COUNT}
        onAdd={onAdd}
      />
      <ModelList
        modelIds={values.modelIds}
        info={info}
        selectedId={selectedId}
        defaultId={values.defaultModelId}
        onSelect={draft.select}
        onSetDefault={draft.setDefault}
        onRemove={draft.removeModel}
      />
    </FormSection>
  );
}
