import type { Locale, LocalePreference } from "@tcode/shared";
import { DEFAULT_LOCALE, sanitizeLocale, sanitizeLocalePreference } from "@tcode/shared";

/**
 * 首帧语言偏好：窗口启动参数 > 本地缓存 > 默认简体中文（并统一收敛已屏蔽语言）。
 * 首帧不读取系统语言，避免英文系统上全新安装先闪出英文；
 * 只有用户显式选择「跟随系统」后才按系统语言解析。
 */
export function resolveInitialLocalePreference(input: {
  initialLocale?: Locale;
  storedPreference: LocalePreference | null;
}): LocalePreference {
  const safeInitial =
    input.initialLocale !== undefined ? sanitizeLocale(input.initialLocale) : undefined;
  const safeStored =
    input.storedPreference !== null ? sanitizeLocalePreference(input.storedPreference) : null;
  return safeInitial ?? safeStored ?? DEFAULT_LOCALE;
}
