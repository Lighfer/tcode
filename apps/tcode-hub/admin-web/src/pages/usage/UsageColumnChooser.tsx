import { Button, Checkbox } from "antd";
import { useId } from "react";
import {
  DEFAULT_USAGE_OPTIONAL_COLUMNS,
  sanitizeUsageColumns,
  USAGE_OPTIONAL_COLUMNS,
  type UsageOptionalColumn,
} from "../../lib/usageColumnChoices.js";

const OPTIONS = USAGE_OPTIONAL_COLUMNS.map(({ key, label }) => ({ value: key, label }));

interface UsageColumnChooserProps {
  /** 展开区的 id，与「列设置」按钮的 aria-controls 对应。 */
  id: string;
  open: boolean;
  value: readonly UsageOptionalColumn[];
  onChange: (columns: readonly UsageOptionalColumn[]) => void;
}

/** 汇总表可选列的勾选区：汇总维度列与可排序指标列始终显示，这里只管不参与排序的诊断类列。 */
export function UsageColumnChooser({ id, open, value, onChange }: UsageColumnChooserProps) {
  const labelId = useId();
  return (
    <div id={id} hidden={!open}>
      <div className="column-chooser">
        <span id={labelId}>显示列</span>
        <Checkbox.Group
          role="group"
          aria-labelledby={labelId}
          options={OPTIONS}
          value={[...value]}
          onChange={(next) => onChange(sanitizeUsageColumns(next) ?? [])}
        />
        <Button
          type="link"
          disabled={value.join() === DEFAULT_USAGE_OPTIONAL_COLUMNS.join()}
          onClick={() => onChange(DEFAULT_USAGE_OPTIONAL_COLUMNS)}
        >
          恢复默认
        </Button>
      </div>
    </div>
  );
}
