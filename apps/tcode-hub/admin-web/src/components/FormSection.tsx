import type { ReactNode } from "react";

/** 抽屉表单里的一个分段：小标题加一句说明，段与段之间用分隔线隔开。 */
export function FormSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="form-section">
      <h3 className="form-section__title">{title}</h3>
      {hint ? <p className="form-section__hint">{hint}</p> : null}
      {children}
    </section>
  );
}
