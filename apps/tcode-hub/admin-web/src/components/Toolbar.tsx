import type { ReactNode } from "react";

/** 工具栏：搜索、筛选、刷新在同一行，窄屏换行；主操作靠右。 */
export function Toolbar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="toolbar">
      <div className="toolbar__filters">{children}</div>
      {actions === undefined ? null : <div className="toolbar__actions">{actions}</div>}
    </div>
  );
}

/** 表格操作列：文字按钮横向排列。 */
export function RowActions({ children }: { children: ReactNode }) {
  return <div className="row-actions">{children}</div>;
}
