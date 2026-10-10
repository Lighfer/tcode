export type ThemeMode = "light";
/** 固定亮色，旧的明暗偏好和系统主题都不参与管理台决策。 */
export function resolveThemeMode(_stored: string | null): ThemeMode {
  return "light";
}
export function resolveAppliedTheme(_mode: string, _prefersDark: boolean): ThemeMode {
  return "light";
}
export function applyTheme(): void {
  document.documentElement.dataset.theme = "light";
}
