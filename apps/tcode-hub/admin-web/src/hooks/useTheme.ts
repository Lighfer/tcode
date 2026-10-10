import { useEffect } from "react";
import { applyTheme } from "../theme.js";
/** 默认样式和 HTML 元信息已经是亮色，挂载只同步固定标记。 */
export function useTheme(): void {
  useEffect(() => applyTheme(), []);
}
