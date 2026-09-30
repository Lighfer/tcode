import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { useI18n } from "../i18n/index.js";
import { Dialog } from "./Dialog.js";

interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown> | void;
}

/** 二次确认：页面调用 `confirm(...)` 发起请求，并把返回的 `dialog` 节点渲染在页面里。 */
export function useConfirm(): { confirm: (request: ConfirmRequest) => void; dialog: ReactNode } {
  const { t } = useI18n();
  const [pending, setPending] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const close = useCallback(() => setPending(null), []);

  const submit = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await pending.onConfirm();
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const dialog = (
    <Dialog open={pending !== null} title={pending?.title ?? ""} onClose={close}>
      <p>{pending?.message}</p>
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={close} disabled={busy}>
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className={`btn ${pending?.danger ? "btn--danger" : "btn--primary"}`}
          onClick={submit}
          disabled={busy}
        >
          {pending?.confirmLabel}
        </button>
      </div>
    </Dialog>
  );

  return { confirm: setPending, dialog };
}
