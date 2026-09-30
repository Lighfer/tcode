import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** 基于原生 `<dialog>` 的模态框：焦点管理与 Esc 关闭由浏览器提供，内容只在打开时渲染以便表单状态随之重置。 */
export function Dialog({ open, title, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className="dialog" aria-label={title} onClose={onClose}>
      {open ? (
        <div className="dialog__inner">
          <h2 className="dialog__title">{title}</h2>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
