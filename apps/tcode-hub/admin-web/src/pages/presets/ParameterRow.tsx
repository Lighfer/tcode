import { Button } from "antd";
import { useId, type ReactNode } from "react";
import { StatusTag } from "../../components/StatusTag.js";
import { ITEM_LABELS, type ParameterItem } from "../../lib/modelRules/parameters.js";
import type { EditorContext } from "./editorTypes.js";

/** 条目被修改时的标记与“恢复默认”按钮；没有修改时不占位。 */
export function ModifiedMark({ ctx, item }: { ctx: EditorContext; item: ParameterItem }) {
  if (!ctx.modified.has(item)) return null;
  return (
    <span className="modified-mark">
      <StatusTag tone="info">已修改</StatusTag>
      <Button
        type="link"
        size="small"
        aria-label={`恢复${ITEM_LABELS[item]}的默认值`}
        onClick={() => ctx.restore(item)}
      >
        恢复默认
      </Button>
    </span>
  );
}

interface ParameterRowProps {
  ctx: EditorContext;
  item: ParameterItem;
  /** 标签下方的一句说明。 */
  hint?: string;
  /** 控件下方的默认值说明，修改后仍能看到原来的值。 */
  defaultText?: string;
  /** 控件；`id` 用于与标签关联。 */
  children: (id: string) => ReactNode;
}

/** 参数行：左侧是标签、说明与修改标记，右侧是控件与默认值。 */
export function ParameterRow({ ctx, item, hint, defaultText, children }: ParameterRowProps) {
  const id = useId();
  return (
    <div className="param-row">
      <div className="param-row__label">
        <label htmlFor={id}>{ITEM_LABELS[item]}</label>
        {hint ? <span className="param-row__hint">{hint}</span> : null}
        <ModifiedMark ctx={ctx} item={item} />
      </div>
      <div className="param-row__control">
        {children(id)}
        {defaultText ? <span className="param-row__default">默认：{defaultText}</span> : null}
      </div>
    </div>
  );
}
