export type ThemeMode = "system" | "light" | "dark";
type AppliedTheme = "light" | "dark";

const THEME_STORAGE_KEY = "tcode-hub-admin.theme";
export const THEME_MODES: readonly ThemeMode[] = ["system", "light", "dark"];

export function resolveThemeMode(stored: string | null): ThemeMode {
  return stored === "light" || stored === "dark" ? stored : "system";
}

export function resolveAppliedTheme(mode: ThemeMode, prefersDark: boolean): AppliedTheme {
  if (mode === "system") return prefersDark ? "dark" : "light";
  return mode;
}

export function readStoredThemeMode(): ThemeMode {
  try {
    return resolveThemeMode(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function storeThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // 存储不可用时本次会话仍然生效，只是刷新后回到跟随系统。
  }
}

function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset.theme = resolveAppliedTheme(mode, systemPrefersDark());
}
