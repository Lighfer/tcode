import { interpolate } from "../lib/format.js";
import { en } from "./en.js";
import { zh, type MessageKey } from "./zh.js";

export type Locale = "zh" | "en";
export type TranslateParams = Readonly<Record<string, string | number>>;
export type Translate = (key: MessageKey, params?: TranslateParams) => string;

export const LOCALE_STORAGE_KEY = "tcode-hub-admin.locale";
export const DEFAULT_LOCALE: Locale = "zh";

const DICTIONARIES: Readonly<Record<Locale, Readonly<Record<MessageKey, string>>>> = { zh, en };

/** 日期格式化使用的 BCP 47 语言标签。 */
export const DATE_LOCALES: Readonly<Record<Locale, string>> = { zh: "zh-CN", en: "en-US" };

/** 只认用户显式保存的选择，其余情况一律使用中文，不随浏览器语言变化。 */
export function resolveLocale(stored: string | null): Locale {
  return stored === "en" || stored === "zh" ? stored : DEFAULT_LOCALE;
}

export function translate(locale: Locale, key: MessageKey, params?: TranslateParams): string {
  return interpolate(DICTIONARIES[locale][key], params);
}
