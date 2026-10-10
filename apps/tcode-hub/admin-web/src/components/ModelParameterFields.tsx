import { useState } from "react";
import { Field } from "./ui.js";
import { matchingMap } from "../lib/modelParameterChoices.js";

export function ModelBooleanField({
  label,
  value,
  disabled,
  onChange,
  hint,
}: {
  label: string;
  value: boolean | undefined;
  disabled: boolean;
  onChange: (value: boolean | undefined) => void;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <select
          id={id}
          className="input"
          disabled={disabled}
          value={value === undefined ? "inherit" : String(value)}
          onChange={(event) =>
            onChange(event.target.value === "inherit" ? undefined : event.target.value === "true")
          }
        >
          <option value="inherit">继承随包基础规则</option>
          <option value="true">启用 / 支持</option>
          <option value="false">停用 / 不支持</option>
        </select>
      )}
    </Field>
  );
}

export function ModelNumberField({
  label,
  value,
  choices,
  disabled,
  onChange,
  unlimited = false,
  hint,
}: {
  label: string;
  value: string;
  choices: readonly number[];
  disabled: boolean;
  onChange: (value: string) => void;
  unlimited?: boolean;
  hint?: string;
}) {
  const [custom, setCustom] = useState(
    () => !!value && value !== "unlimited" && !choices.includes(Number(value)),
  );
  const mode =
    value === "" || value === "unlimited"
      ? value
      : custom || !choices.includes(Number(value))
        ? "custom"
        : value;
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <>
          <select
            id={id}
            className="input"
            disabled={disabled}
            value={custom ? "custom" : mode}
            onChange={(event) => {
              const next = event.target.value;
              setCustom(next === "custom");
              onChange(next === "custom" ? (value && value !== "unlimited" ? value : "") : next);
            }}
          >
            <option value="">继承随包基础规则</option>
            {unlimited ? <option value="unlimited">不限制</option> : null}
            {choices.map((choice) => (
              <option key={choice} value={choice}>
                {choice.toLocaleString("zh-CN")}
                {unlimited ? " 张" : " 词元"}
              </option>
            ))}
            <option value="custom">自定义正整数</option>
          </select>
          {custom ? (
            <input
              className="input"
              type="text"
              inputMode="numeric"
              disabled={disabled}
              aria-label={`${label}自定义数值`}
              placeholder={unlimited ? "1–1000" : "填写正整数；清空则继承"}
              value={value === "unlimited" ? "" : value}
              onChange={(event) => onChange(event.target.value)}
            />
          ) : null}
        </>
      )}
    </Field>
  );
}

export function ModelMapField({
  label,
  source,
  choices,
  disabled,
  onChange,
}: {
  label: string;
  source: string;
  choices: readonly { id: string; label: string; source: string }[];
  disabled: boolean;
  onChange: (source: string) => void;
}) {
  const [custom, setCustom] = useState(() => matchingMap(choices, source) === "custom");
  const mode = custom ? "custom" : matchingMap(choices, source);
  return (
    <Field
      label={label}
      hint="选择服务实际支持的字段；不确定时先继承目录。特殊接口可展开自定义表达式。"
    >
      {(id) => (
        <>
          <select
            id={id}
            className="input"
            value={mode}
            disabled={disabled}
            onChange={(event) => {
              setCustom(event.target.value === "custom");
              const selected = choices.find((choice) => choice.id === event.target.value);
              if (selected) onChange(selected.source);
            }}
          >
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
            <option value="custom">自定义映射表达式（高级）</option>
          </select>
          {custom ? (
            <textarea
              className="input code-input"
              rows={5}
              aria-label={`${label}自定义表达式`}
              spellCheck={false}
              value={source}
              disabled={disabled}
              onChange={(event) => onChange(event.target.value)}
            />
          ) : null}
        </>
      )}
    </Field>
  );
}
