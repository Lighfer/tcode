import { CheckOutlined, CopyOutlined } from "./icons.js";
import { App, Button } from "antd";
import { useCopy } from "../hooks/useCopy.js";

/** 图标复制按钮；`label` 说明复制的是什么，用于控件名称。 */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const { message } = App.useApp();
  const { copied, copy } = useCopy();
  const name = copied ? "已复制" : `复制${label}`;
  return (
    <Button
      type="text"
      size="small"
      className="copy-button"
      icon={copied ? <CheckOutlined /> : <CopyOutlined />}
      aria-label={name}
      title={name}
      onClick={async () => {
        if (!(await copy(value))) message.warning("复制失败，请手动选择文本");
      }}
    />
  );
}
