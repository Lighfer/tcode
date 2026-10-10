import { ArrowUp, ArrowDown, X } from "lucide-react";
import { moveChoice } from "../lib/sharedClientConfigForm.js";
export function OrderedSharedChoices({
  values,
  name,
  disabled,
  onChange,
}: {
  values: readonly string[];
  name(value: string): string;
  disabled: boolean;
  onChange(values: string[]): void;
}) {
  return (
    <ol className="shared-order-list">
      {values.map((value, index) => (
        <li key={value}>
          <span className="shared-order-list__label">
            {index + 1}. {name(value)}
          </span>
          <span className="shared-order-list__actions">
            <button
              className="btn btn--icon"
              type="button"
              disabled={disabled || index === 0}
              aria-label={`上移${name(value)}`}
              onClick={() => onChange(moveChoice(values, index, -1))}
            >
              <ArrowUp size={15} />
            </button>
            <button
              className="btn btn--icon"
              type="button"
              disabled={disabled || index === values.length - 1}
              aria-label={`下移${name(value)}`}
              onClick={() => onChange(moveChoice(values, index, 1))}
            >
              <ArrowDown size={15} />
            </button>
            <button
              className="btn btn--icon"
              type="button"
              disabled={disabled}
              aria-label={`移除${name(value)}`}
              onClick={() => onChange(values.filter((item) => item !== value))}
            >
              <X size={15} />
            </button>
          </span>
        </li>
      ))}
    </ol>
  );
}
