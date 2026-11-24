import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isLocale, resolvePersistedUiLocale, sanitizeLocale } from "@tcode/shared";
import type { Locale } from "@tcode/shared";

/**
 * 与 settingService 的 resolveUserHomeDir 保持同一优先级：独立 Dev 实例用 TCODE_DESKTOP_HOME_DIR，
 * 否则用 HOME / USERPROFILE。不能直接用 os.homedir()，否则隔离实例会读到真实用户的设置。
 */
function resolveBootstrapHomeDir(): string {
  const envHome =
    process.env.TCODE_DESKTOP_HOME_DIR?.trim() ||
    process.env.HOME?.trim() ||
    process.env.USERPROFILE?.trim();
  return envHome && envHome.length > 0 ? envHome : homedir();
}

export function resolveApplicationLocaleBootstrapSettingsFile(
  homePath: string = resolveBootstrapHomeDir(),
): string {
  return join(homePath, ".tcode", "v2", "setting.json");
}

export function extractBootstrapApplicationLocale(rawValue: unknown): Locale | undefined {
  if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
    return undefined;
  }
  // setting.json 的 uiLocale（缺失时回落旧字段 locale）是“实际界面语言”，避免冷启动时多语言退化成默认语言；
  // 已屏蔽语言在启动引导阶段同步收敛，防止主进程菜单先闪现已屏蔽语种。
  const locale = resolvePersistedUiLocale(rawValue as Record<string, unknown>);
  return isLocale(locale) ? sanitizeLocale(locale) : undefined;
}

/**
 * 在 Main 模块加载时同步读取持久化的界面语言，作为 currentApplicationLocale 的初值。
 * 文件不存在或读失败时返回 undefined，由调用方在 app ready 后结合默认/系统语言确定。
 */
export function readBootstrapApplicationLocale(
  settingsFile: string = resolveApplicationLocaleBootstrapSettingsFile(),
): Locale | undefined {
  if (!existsSync(settingsFile)) {
    return undefined;
  }
  try {
    return extractBootstrapApplicationLocale(JSON.parse(readFileSync(settingsFile, "utf-8")));
  } catch {
    return undefined;
  }
}
