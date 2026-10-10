import { useId, useState } from "react";
import { Input } from "@/components/ui/input.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

const COUNTS = ["1", "2", "4", "8", "16", "32", "64"];

export function ModelImageLimitControl({
  value,
  inherited,
  allowInherit = true,
  onChange,
}: {
  value: string;
  inherited?: number | null;
  allowInherit?: boolean;
  onChange: (value: string) => void;
}) {
  const { intl } = useTCodeIntl();
  const id = useId();
  const label = intl.formatMessage({ id: "settings.modelProvider.maxImages" });
  const [custom, setCustom] = useState(
    value !== "" && value !== "unlimited" && !COUNTS.includes(value),
  );
  const choice =
    value === ""
      ? allowInherit
        ? ""
        : "unlimited"
      : value === "unlimited"
        ? value
        : custom || !COUNTS.includes(value)
          ? "custom"
          : value;
  return (
    <div data-model-max-images="true" className="space-y-2">
      <label htmlFor={id} className="block text-ui-base text-foreground-subtle">
        {label}
      </label>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <select
          aria-label={intl.formatMessage({ id: "settings.modelProvider.maxImagesPreset" })}
          value={choice}
          onChange={(event) => {
            setCustom(event.target.value === "custom");
            onChange(
              event.target.value === "custom"
                ? value && value !== "unlimited"
                  ? value
                  : "3"
                : event.target.value,
            );
          }}
          className="min-w-0 rounded-md border border-input-border bg-input px-3 text-ui-base text-foreground focus:border-input-border-focused focus:outline-none"
        >
          {allowInherit ? (
            <option value="">
              {intl.formatMessage({ id: "settings.modelProvider.maxImagesInherit" })}
            </option>
          ) : null}
          <option value="unlimited">
            {intl.formatMessage({ id: "settings.modelProvider.maxImagesUnlimited" })}
          </option>
          {COUNTS.map((count) => (
            <option key={count} value={count}>
              {count}
            </option>
          ))}
          <option value="custom">
            {intl.formatMessage({ id: "settings.modelProvider.maxImagesCustom" })}
          </option>
        </select>
        <Input
          id={id}
          type="text"
          inputMode="numeric"
          size="lg"
          value={value === "unlimited" ? "" : value}
          disabled={value === "unlimited"}
          placeholder={inherited == null ? "1–1000" : String(inherited)}
          aria-label={label}
          onChange={(event) => {
            setCustom(true);
            onChange(event.target.value);
          }}
        />
      </div>
      <p className="text-ui-caption text-foreground-subtlest">
        {intl.formatMessage({
          id: allowInherit
            ? "settings.modelProvider.maxImagesHint"
            : "settings.modelProvider.maxImagesFixedHint",
        })}
      </p>
    </div>
  );
}
