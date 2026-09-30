import { useCallback, useEffect, useState } from "react";
import { applyTheme, readStoredThemeMode, storeThemeMode, type ThemeMode } from "../theme.js";

/** 主题选择：跟随系统时监听系统明暗变化并即时应用。 */
export function useTheme(): { mode: ThemeMode; setMode: (mode: ThemeMode) => void } {
  const [mode, setModeState] = useState<ThemeMode>(readStoredThemeMode);

  useEffect(() => {
    applyTheme(mode);
    if (mode !== "system") return undefined;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => applyTheme("system");
    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    storeThemeMode(next);
    setModeState(next);
  }, []);

  return { mode, setMode };
}
