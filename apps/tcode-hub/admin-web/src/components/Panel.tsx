import { useId, type ReactNode } from "react";

interface PanelProps {
  title?: ReactNode;
  /** 标题行右侧的操作。 */
  extra?: ReactNode;
  footer?: ReactNode;
  /** 内容贴边铺满，用于面板内直接放表格。 */
  flush?: boolean;
  children: ReactNode;
}

/** 一个内容块一个面板：标题与操作在面板内，外框由面板提供。 */
export function Panel({ title, extra, footer, flush = false, children }: PanelProps) {
  const titleId = useId();
  const hasHeader = title !== undefined || extra !== undefined;
  return (
    <section
      className={flush ? "panel panel--flush" : "panel"}
      aria-labelledby={title === undefined ? undefined : titleId}
    >
      {hasHeader ? (
        <div className="panel__header">
          <h2 className="panel__title" id={titleId}>
            {title}
          </h2>
          {extra === undefined ? null : <div className="panel__extra">{extra}</div>}
        </div>
      ) : null}
      <div className="panel__body">{children}</div>
      {footer === undefined ? null : <div className="panel__footer">{footer}</div>}
    </section>
  );
}
