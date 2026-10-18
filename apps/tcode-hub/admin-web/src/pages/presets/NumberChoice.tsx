import { Button, InputNumber } from "antd";

export interface NumberChip {
  readonly value: number;
  readonly label: string;
}

interface NumberChoiceProps {
  id: string;
  value: number;
  chips: readonly NumberChip[];
  /** 上游在测试连接时报告的取值；与当前值不同才提供“采用”。 */
  upstreamValue?: number | undefined;
  onChange: (value: number) => void;
}

/** 数值输入加常用取值快捷按钮；清空输入框不会提交，保持原值。 */
export function NumberChoice({ id, value, chips, upstreamValue, onChange }: NumberChoiceProps) {
  return (
    <div className="number-choice">
      <InputNumber
        id={id}
        className="number-choice__input"
        min={1}
        max={Number.MAX_SAFE_INTEGER}
        precision={0}
        value={value}
        suffix="tokens"
        onChange={(next) => {
          if (next !== null) onChange(next);
        }}
      />
      <div className="number-choice__chips" role="group" aria-label="常用取值">
        {chips.map((chip) => (
          <Button
            key={chip.value}
            size="small"
            type={chip.value === value ? "primary" : "default"}
            aria-pressed={chip.value === value}
            title={`${chip.value.toLocaleString("en-US")} tokens`}
            onClick={() => onChange(chip.value)}
          >
            {chip.label}
          </Button>
        ))}
        {upstreamValue !== undefined && upstreamValue !== value ? (
          <Button size="small" type="dashed" onClick={() => onChange(upstreamValue)}>
            采用上游报告的 {upstreamValue.toLocaleString("en-US")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
