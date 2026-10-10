import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { ReactNode } from "react";

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  closeDisabled?: boolean;
  children: ReactNode;
}

/** 基于原生 `<dialog>` 的模态框：焦点管理与 Esc 关闭由浏览器提供，内容只在打开时渲染以便表单状态随之重置。 */
export function Dialog({ open, title, onClose, closeDisabled = false, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={title}
      onClose={onClose}
      onCancel={(event) => {
        // 原生 Esc 会先关闭元素；写操作未结束时阻止它，保持预览与 React 状态一致，失败后才能原位重试。
        if (closeDisabled) event.preventDefault();
      }}
    >
      {open ? (
        <div className="dialog__inner">
          <div className="dialog__heading">
            <h2 className="dialog__title">{title}</h2>
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              aria-label="关闭弹窗"
              disabled={closeDisabled}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
