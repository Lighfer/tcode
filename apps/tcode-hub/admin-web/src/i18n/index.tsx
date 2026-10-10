import { createContext, useContext, useEffect, type ReactNode } from "react";
import { translate, type Locale, type Translate } from "./translate.js";

interface I18nValue {
  locale: Locale;
  dateLocale: string;
  t: Translate;
}
const value: I18nValue = {
  locale: "zh",
  dateLocale: "zh-CN",
  t: (key, params) => translate("zh", key, params),
};
const I18nContext = createContext<I18nValue | null>(null);
/** 管理台只有中文，不再读取或写入浏览器中的旧语言偏好。 */
export function I18nProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.lang = "zh-CN";
  }, []);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
export function useI18n(): I18nValue {
  const current = useContext(I18nContext);
  if (!current) throw new Error("useI18n 必须在 I18nProvider 内使用");
  return current;
}
