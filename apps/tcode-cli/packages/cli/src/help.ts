import { getTCodeCopy, type SupportedLocale, type UiLocale } from "@tcode/i18n";

export function formatCliHelp(
  version: string,
  locale?: UiLocale,
  detectedLocale?: SupportedLocale,
): string {
  return getTCodeCopy(locale, detectedLocale).cli.help(version);
}
