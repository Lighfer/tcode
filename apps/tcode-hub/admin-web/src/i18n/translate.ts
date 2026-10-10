import { interpolate } from "../lib/format.js";
import { zh, type MessageKey } from "./zh.js";

export type Locale = "zh";
export type TranslateParams = Readonly<Record<string, string | number>>;
export type Translate = (key: MessageKey, params?: TranslateParams) => string;
export const DEFAULT_LOCALE: Locale = "zh";
export const DATE_LOCALES: Readonly<Record<Locale, string>> = { zh: "zh-CN" };
/** 旧英文偏好不得使新版管理台进入已移除的语言模式。 */
export function resolveLocale(_stored: string | null): Locale {
  return DEFAULT_LOCALE;
}
export function translate(_locale: string, key: MessageKey, params?: TranslateParams): string {
  return interpolate(zh[key], params);
}
