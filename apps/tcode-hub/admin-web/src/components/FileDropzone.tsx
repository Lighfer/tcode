import { Button } from "antd";
import { useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import { UploadOutlined } from "./icons.js";

interface FileDropzoneProps {
  /** 控件名称，例如「更新文件」。 */
  label: string;
  disabled?: boolean;
  /** 选择或拖入的文件，保持选择顺序。 */
  onFiles: (files: File[]) => void;
  /** 选择按钮下方的说明。 */
  hint?: ReactNode;
  /** 放在选择区下方的内容；拖入文件的有效范围覆盖整个组件。 */
  children?: ReactNode;
}

const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

/**
 * 多文件选择：按钮是唯一的键盘与读屏入口，原生文件输入隐藏；文件也可以直接拖入组件范围内。
 * 选择后立即清空原生输入，再次选择同一个文件仍会触发 change。
 */
export function FileDropzone({
  label,
  disabled = false,
  onFiles,
  hint,
  children,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // dragenter / dragleave 会在子元素之间反复触发，用深度计数判断指针是否仍在组件内。
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length > 0) onFiles(picked);
  };

  const enter = (event: DragEvent) => {
    if (disabled || !carriesFiles(event)) return;
    event.preventDefault();
    depth.current += 1;
    setDragging(true);
  };

  const leave = (event: DragEvent) => {
    if (disabled || !carriesFiles(event)) return;
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };

  const drop = (event: DragEvent) => {
    if (disabled || !carriesFiles(event)) return;
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    const dropped = Array.from(event.dataTransfer.files);
    if (dropped.length > 0) onFiles(dropped);
  };

  return (
    <div
      className={dragging ? "dropzone dropzone--dragging" : "dropzone"}
      onDragEnter={enter}
      onDragOver={(event) => {
        if (!disabled && carriesFiles(event)) event.preventDefault();
      }}
      onDragLeave={leave}
      onDrop={drop}
    >
      <div className="dropzone__picker">
        <input ref={inputRef} hidden multiple type="file" disabled={disabled} onChange={pick} />
        <Button
          icon={<UploadOutlined />}
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          选择{label}（可多选）
        </Button>
        <span className="muted">或把文件拖到这里</span>
      </div>
      {hint ? <p className="dropzone__hint">{hint}</p> : null}
      {children}
      {dragging ? (
        <div className="dropzone__overlay" aria-hidden="true">
          松开鼠标，添加到上传队列
        </div>
      ) : null}
    </div>
  );
}
