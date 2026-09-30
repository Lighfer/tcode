import type { ReactNode } from "react";

interface PageFrameProps {
  title: string;
  subtitle: string;
  actions?: ReactNode;
  children: ReactNode;
}

/** 所有页面共用的标题区与内容区：标题加弱化的副标题，操作按钮靠右。 */
export function PageFrame({ title, subtitle, actions, children }: PageFrameProps) {
  return (
    <>
      <header className="frame__header">
        <div>
          <h1 className="frame__title">{title}</h1>
          <p className="frame__subtitle">{subtitle}</p>
        </div>
        {actions ? <div className="frame__actions">{actions}</div> : null}
      </header>
      <div className="frame__body">{children}</div>
    </>
  );
}
