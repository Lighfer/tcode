import type { UiLocale, SupportedLocale } from "@tcode/contracts";
import { enUS } from "./locales/en-US.js";
import { zhCN } from "./locales/zh-CN.js";
import {
  DEFAULT_LOCALE,
  detectLocale,
  isSupportedLocale,
  isUiLocale,
  resolveLocale,
  SUPPORTED_LOCALES,
} from "./locale.js";
import type { TCodeCopy } from "./types.js";

export {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  detectLocale,
  isSupportedLocale,
  isUiLocale,
  resolveLocale,
};
export type { LocaleDetectionInput } from "./locale.js";
export type { CliCopy, TuiCopy, UiLocale, SupportedLocale, TCodeCopy } from "./types.js";

const CATALOGS: Record<SupportedLocale, TCodeCopy> = {
  "en-US": enUS,
  "zh-CN": zhCN,
};

export function getTCodeCopy(locale?: UiLocale | string, detected?: string | null): TCodeCopy {
  return CATALOGS[resolveLocale(locale, detected)];
}
