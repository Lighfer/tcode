import type { ReactNode } from "react";
import { CopyButton } from "./CopyButton.js";

export interface KeyValueItem {
  readonly key: string;
  readonly label: string;
  readonly value: ReactNode;
  /** 提供后在值后面显示复制按钮。 */
  readonly copyValue?: string;
  readonly mono?: boolean;
}

/** 键值面板：运行信息、详情等排查时要看的内容常显，值过长时换行。 */
export function KeyValueList({ items }: { items: readonly KeyValueItem[] }) {
  return (
    <dl className="kv-list">
      {items.map((item) => (
        <div key={item.key} className="kv-list__item">
          <dt className="kv-list__label">{item.label}</dt>
          <dd className="kv-list__value">
            <span className={item.mono ? "mono wrap-anywhere" : "wrap-anywhere"}>{item.value}</span>
            {item.copyValue === undefined ? null : (
              <CopyButton value={item.copyValue} label={item.label} />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
