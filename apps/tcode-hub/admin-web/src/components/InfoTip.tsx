import { QuestionCircleOutlined } from "./icons.js";
import { Tooltip } from "antd";
import type { ReactNode } from "react";

/** 问号提示：只放使用者可能做错或来源不明之处的说明，可用键盘聚焦查看。 */
export function InfoTip({ title, label = "说明" }: { title: ReactNode; label?: string }) {
  return (
    <Tooltip title={title} placement="top" trigger={["hover", "focus"]}>
      <span className="info-tip" tabIndex={0} role="img" aria-label={label}>
        <QuestionCircleOutlined />
      </span>
    </Tooltip>
  );
}

/** 表头文字加问号提示，用于需要交代口径的列。 */
export function ColumnTitle({ title, tip }: { title: string; tip: string }) {
  return (
    <span className="column-title-tip">
      {title}
      <InfoTip title={tip} label={`${title}说明`} />
    </span>
  );
}
