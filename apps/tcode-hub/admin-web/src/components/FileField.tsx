import { CloseOutlined, UploadOutlined } from "./icons.js";
import { Button } from "antd";
import { useEffect, useId, useRef } from "react";
import { formatBytes } from "../lib/format.js";

interface FileFieldProps {
  file: File | null;
  onChange: (file: File | null) => void;
  /** 原生 accept 过滤，例如 `.zip`。 */
  accept?: string;
  disabled?: boolean;
  /** 控件名称，例如「插件压缩包」。 */
  label: string;
}

/** 单文件选择：按钮加已选文件名与大小，可清除；按钮是唯一的键盘与读屏入口，文件输入本身隐藏。 */
export function FileField({ file, onChange, accept, disabled = false, label }: FileFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const nameId = useId();

  // 所选文件被清空（点击清除、上传成功后由父组件重置）时同步清空原生输入：
  // 否则浏览器认为选择没有变化，再次选择同一个文件不会触发 change。
  useEffect(() => {
    if (file === null && inputRef.current) inputRef.current.value = "";
  }, [file]);

  return (
    <div className="file-field">
      <input
        ref={inputRef}
        hidden
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
      <Button
        icon={<UploadOutlined />}
        disabled={disabled}
        aria-describedby={file ? nameId : undefined}
        onClick={() => inputRef.current?.click()}
      >
        {file ? "重新选择" : `选择${label}`}
      </Button>
      {file ? (
        <span className="file-field__name" id={nameId}>
          <span className="wrap-anywhere">{file.name}</span>
          <span className="muted numeric">{formatBytes(file.size)}</span>
          <Button
            type="text"
            size="small"
            icon={<CloseOutlined />}
            disabled={disabled}
            aria-label={`清除已选${label}`}
            onClick={() => onChange(null)}
          />
        </span>
      ) : null}
    </div>
  );
}
