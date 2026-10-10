import { useCallback, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useI18n } from "../i18n/index.js";
import { describeError } from "../api/describeError.js";
import { Dialog } from "./Dialog.js";
import { Notice } from "./ui.js";

interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: (reportError: (message: string) => void) => Promise<unknown> | void;
}

/** 二次确认：页面调用 `confirm(...)` 发起请求，并把返回的 `dialog` 节点渲染在页面里。 */
export function useConfirm(): { confirm: (request: ConfirmRequest) => void; dialog: ReactNode } {
  const { t } = useI18n();
  const [pending, setPending] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submitting = useRef(false);

  const close = useCallback(() => setPending(null), []);
  const confirm = useCallback((request: ConfirmRequest) => {
    setProblem(null);
    setPending(request);
  }, []);

  const submit = async () => {
    if (!pending || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setProblem(null);
    try {
      // 删除受引用保护时不能关闭弹窗并隐藏原因；明确失败保留确认，成功后再关闭。
      const result = await pending.onConfirm(setProblem);
      if (result !== false) setPending(null);
    } catch (error) {
      setProblem(describeError(error, t));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const dialog = (
    <Dialog
      open={pending !== null}
      title={pending?.title ?? ""}
      onClose={close}
      closeDisabled={busy}
    >
      <p>{pending?.message}</p>
      {problem ? (
        <div role="alert">
          <Notice tone="danger">{problem}</Notice>
        </div>
      ) : null}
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

  return { confirm, dialog };
}
