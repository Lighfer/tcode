import { Monitor, Moon, Sun } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../i18n/index.js";
import type { Locale } from "../i18n/translate.js";
import type { MessageKey } from "../i18n/zh.js";
import { THEME_MODES, type ThemeMode } from "../theme.js";

const THEME_ICONS: Readonly<Record<ThemeMode, LucideIcon>> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

const LOCALE_LABELS: ReadonlyArray<readonly [Locale, string]> = [
  ["zh", "中文"],
  ["en", "EN"],
];

export function ThemeToggle({
  mode,
  onChange,
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="segmented" role="group" aria-label={t("theme.label")}>
      {THEME_MODES.map((value) => {
        const Icon = THEME_ICONS[value];
        const label = t(`theme.${value}` satisfies MessageKey);
        return (
          <button
            key={value}
            type="button"
            aria-pressed={value === mode}
            aria-label={label}
            title={label}
            onClick={() => onChange(value)}
          >
            <Icon size={14} />
          </button>
        );
      })}
    </div>
  );
}

export function LocaleToggle() {
  const { t, locale, setLocale } = useI18n();
  return (
    <div className="segmented" role="group" aria-label={t("locale.label")}>
      {LOCALE_LABELS.map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === locale}
          onClick={() => setLocale(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
