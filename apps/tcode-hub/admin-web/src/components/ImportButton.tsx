import { UploadOutlined } from "./icons.js";
import { Button } from "antd";
import { useRef, type ReactNode } from "react";

interface ImportButtonProps {
  children: ReactNode;
  /** 原生 accept 过滤，例如 `.json,application/json`。 */
  accept: string;
  disabled?: boolean;
  /** 选定文件后调用；同一个文件可以连续选择两次。 */
  onFile: (file: File) => void;
}

/** 页头的「导入」按钮：点击后弹出系统文件选择器，文件输入本身隐藏。 */
export function ImportButton({ children, accept, disabled = false, onFile }: ImportButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        hidden
        type="file"
        accept={accept}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      <Button icon={<UploadOutlined />} disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </Button>
    </>
  );
}
