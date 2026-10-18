import type { ReactNode } from "react";
import { InfoTip } from "./InfoTip.js";

interface PageHeaderProps {
  title: string;
  /** 标题旁的说明提示；只在确有必须交代的口径时使用。 */
  hint?: ReactNode;
  /** 右侧操作区（刷新、导入导出、新建等），窄屏自动换行。 */
  children?: ReactNode;
}

export function PageHeader({ title, hint, children }: PageHeaderProps) {
  return (
    <header className="page-header">
      <h1 className="page-header__title">
        {title}
        {hint ? <InfoTip title={hint} label={`${title}说明`} /> : null}
      </h1>
      {children ? <div className="page-header__actions">{children}</div> : null}
    </header>
  );
}
