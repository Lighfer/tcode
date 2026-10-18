import type { ReactNode } from "react";

export type StatusTone = "success" | "warning" | "error" | "info" | "neutral";

/** 圆点加文字的状态标签；颜色只表达状态，含义始终由文字给出。 */
export function StatusTag({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span className={`status-tag status-tag--${tone}`}>
      <span className="status-tag__dot" aria-hidden="true" />
      {children}
    </span>
  );
}
