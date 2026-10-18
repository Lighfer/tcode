import { useId, type ReactNode } from "react";

/** 参数编辑器里的一个分区：标题、一句说明与内容。 */
export function EditorSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section className="editor-section" aria-labelledby={titleId}>
      <h4 id={titleId} className="editor-section__title">
        {title}
      </h4>
      {hint ? <p className="editor-section__hint">{hint}</p> : null}
      {children}
    </section>
  );
}
