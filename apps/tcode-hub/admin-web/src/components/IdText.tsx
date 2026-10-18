import { shortHash } from "../lib/format.js";
import { CopyButton } from "./CopyButton.js";

interface IdTextProps {
  value: string;
  /** 复制按钮的控件名称，例如「安装标识」。 */
  label: string;
  /** 超过该长度时缩写显示，悬停显示全文。 */
  maxLength?: number;
  copyable?: boolean;
}

/** 标识类文本（安装标识、分享码、哈希、路径）：等宽、过长省略、悬停全文、可复制。 */
export function IdText({ value, label, maxLength, copyable = true }: IdTextProps) {
  const display = maxLength === undefined ? value : shortHash(value, maxLength);
  return (
    <span className="id-text">
      <span className="id-text__value mono" title={value}>
        {display}
      </span>
      {copyable ? <CopyButton value={value} label={label} /> : null}
    </span>
  );
}
