import { useCallback } from "react";
import { ENABLED_LOCALES, type Locale } from "@tcode/shared";
import { TID_LOCALE_TOGGLE } from "@tcode/shared";
import { useTCodeIntl } from "./IntlProvider.js";

/** 按钮上的短标签用各语言本名缩写，不随界面语言翻译。 */
const LOCALE_LABELS: Record<Locale, string> = {
  "zh-CN": "中",
  "en-US": "En",
  "ja-JP": "日",
  "ko-KR": "한",
  "es-ES": "Es",
  "pt-BR": "Pt",
  "ru-RU": "Ру",
  "id-ID": "Id",
  "hi-IN": "हि",
  "tr-TR": "Tr",
};

/**
 * 语言切换按钮 —— 点击按 ENABLED_LOCALES 顺序循环切换已开放语言
 */
export function LocaleSwitcher() {
  const { intl, locale, setLocale } = useTCodeIntl();

  const cycleLocale = useCallback(() => {
    const idx = ENABLED_LOCALES.indexOf(locale);
    const next = ENABLED_LOCALES[(idx + 1) % ENABLED_LOCALES.length] ?? ENABLED_LOCALES[0];
    if (next) {
      setLocale(next);
    }
  }, [locale, setLocale]);

  return (
    <button
      onClick={cycleLocale}
      data-testid={TID_LOCALE_TOGGLE}
      lang={locale}
      className="cursor-pointer rounded-lg bg-btn-alt-bg px-3 py-1 text-ui-base text-btn-alt-text transition hover:bg-surface-raised"
      title={intl.formatMessage({ id: "locale.switchLanguage" })}
    >
      {LOCALE_LABELS[locale]}
    </button>
  );
}
