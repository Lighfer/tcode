import type { ReactNode } from "react";

interface StatItem {
  readonly key: string;
  readonly label: string;
  readonly value: ReactNode;
  readonly hint?: ReactNode;
  /** 提供后整块可聚焦并可点击，用于跳转对应页面。 */
  readonly onClick?: () => void;
}

/** 指标横向排列的统计条；数字使用等宽数字，避免刷新时抖动。 */
export function StatStrip({ items, label }: { items: readonly StatItem[]; label: string }) {
  return (
    <div className="stat-strip" role="group" aria-label={label}>
      {items.map((item) => {
        const content = (
          <>
            <span className="stat-tile__label">{item.label}</span>
            <span className="stat-tile__value numeric">{item.value}</span>
            {item.hint === undefined ? null : <span className="stat-tile__hint">{item.hint}</span>}
          </>
        );
        return item.onClick ? (
          <button
            key={item.key}
            type="button"
            className="stat-tile stat-tile--action"
            onClick={item.onClick}
          >
            {content}
          </button>
        ) : (
          <div key={item.key} className="stat-tile">
            {content}
          </div>
        );
      })}
    </div>
  );
}
