import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { ModelChoice } from "../lib/modelChoices.js";
import { Field } from "./ui.js";

export function ModelSelection({
  choices,
  selected,
  onChange,
  disabled = false,
}: {
  choices: readonly ModelChoice[];
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const [custom, setCustom] = useState("");
  const known = new Map(choices.map((choice) => [choice.id, choice]));
  for (const id of selected) if (!known.has(id)) known.set(id, { id, source: "configured" });
  const add = () => {
    const id = custom.trim();
    if (!id || /[\s,]/.test(id) || selected.length >= 50) return;
    onChange([...new Set([...selected, id])]);
    setCustom("");
  };
  return (
    <section className="form-section">
      <div className="form-section__heading">
        <h3>选择模型</h3>
        <p>勾选已登记的模型，也可以添加模型服务提供的自定义 ID。</p>
      </div>
      {known.size ? (
        <div className="model-choice-list">
          {[...known.values()].map((choice) => (
            <label className="model-choice" key={choice.id}>
              <input
                type="checkbox"
                checked={selected.includes(choice.id)}
                disabled={disabled || (!selected.includes(choice.id) && selected.length >= 50)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, choice.id]
                      : selected.filter((id) => id !== choice.id),
                  )
                }
              />
              <span>
                <strong>{choice.id}</strong>
                <small>已登记模型</small>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <div className="empty-hint">
          尚无已登记模型。请在下方填写服务提供的模型 ID，保存后便可复用。
        </div>
      )}
      <Field label="添加自定义模型" hint="从模型服务的说明中获取精确 ID；最多选择 50 个。">
        {(id) => (
          <div className="input-action">
            <input
              id={id}
              className="input"
              value={custom}
              disabled={disabled}
              placeholder="例如：deepseek-flash"
              onChange={(event) => setCustom(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  add();
                }
              }}
            />
            <button
              type="button"
              className="btn"
              disabled={
                disabled || !custom.trim() || /[\s,]/.test(custom.trim()) || selected.length >= 50
              }
              onClick={add}
            >
              <Plus size={16} />
              添加
            </button>
          </div>
        )}
      </Field>
      {selected.length ? (
        <div className="selection-summary">
          <span>已选择 {selected.length} 个</span>
          <div className="choice-row">
            {selected.map((id) => (
              <span className="selected-tag" key={id}>
                {id}
                <button
                  type="button"
                  aria-label={"移除模型 " + id}
                  disabled={disabled}
                  onClick={() => onChange(selected.filter((model) => model !== id))}
                >
                  <X size={14} />
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
