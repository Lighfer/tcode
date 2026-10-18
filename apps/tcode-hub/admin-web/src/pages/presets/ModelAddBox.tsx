import { Select } from "antd";
import type { SuggestionGroup } from "../../lib/modelRules/suggestions.js";

/** 粘贴一串模型 ID 时按这些符号拆开。 */
const TOKEN_SEPARATORS = [",", "，", ";", "；", " ", "\n"];

interface ModelAddBoxProps {
  groups: readonly SuggestionGroup[];
  disabled: boolean;
  onAdd: (modelIds: string[]) => void;
}

/**
 * 添加模型：直接输入（回车确认，可一次粘贴多个），或从候选里选。
 * 已添加的模型在下方列表里展示，这里始终是空的输入框，选中即添加。
 */
export function ModelAddBox({ groups, disabled, onAdd }: ModelAddBoxProps) {
  return (
    <Select<string[]>
      mode="tags"
      aria-label="添加模型"
      className="model-add-box"
      value={[]}
      disabled={disabled}
      placeholder="输入模型 ID 后回车，或从候选中选择"
      tokenSeparators={TOKEN_SEPARATORS}
      notFoundContent={null}
      options={groups.map((group) => ({
        label: group.label,
        options: group.modelIds.map((id) => ({ value: id, label: id })),
      }))}
      onChange={onAdd}
    />
  );
}
