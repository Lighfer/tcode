import { Send } from "lucide-react";
import { TerminalIp } from "../components/TerminalIp.js";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api/endpoints.js";
import type { TerminalEntry } from "../api/types.js";
import { Dialog } from "../components/Dialog.js";
import { useToast } from "../components/Toast.js";
import { Field, Notice, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useI18n } from "../i18n/index.js";
import { formatDateTime } from "../lib/format.js";
import { prepareMessage, type MessageAttempt, type MessageDraft } from "../lib/messageForm.js";
import { terminalOsLabel } from "../lib/terminalFilters.js";

const EMPTY_DRAFT: MessageDraft = {
  title: "",
  body: "",
  scope: "selected",
  selectedIds: [],
  lifetimeHours: 24,
};

/** 本页只保存未提交草稿；成功发布由 Hub 持有，失败重试复用原命令，正文始终按纯文本渲染。 */
export function MessageComposer({
  terminals,
  onSent,
  initialSelectedIds,
  onSelectionConsumed,
}: {
  terminals: readonly TerminalEntry[];
  onSent: () => void;
  initialSelectedIds: readonly string[];
  onSelectionConsumed: () => void;
}) {
  const { t, dateLocale } = useI18n();
  const toast = useToast();
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<MessageDraft>(() => ({
    ...EMPTY_DRAFT,
    selectedIds: [...initialSelectedIds],
  }));
  const [preview, setPreview] = useState<MessageAttempt | null>(null);
  const previous = useRef<MessageAttempt | null>(null);
  useEffect(onSelectionConsumed, [onSelectionConsumed]);
  const set = <K extends keyof MessageDraft>(key: K, value: MessageDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const selectedIds = new Set(draft.selectedIds);
  const prepare = (event: FormEvent) => {
    event.preventDefault();
    const prepared = prepareMessage(
      draft,
      terminals.map((terminal) => terminal.id),
      Date.now(),
      previous.current,
    );
    if (!prepared.ok) {
      toast.error(t(prepared.issue));
      return;
    }
    previous.current = prepared.attempt;
    setPreview(prepared.attempt);
  };
  const publish = async () => {
    if (!preview || busy) return;
    const result = await run(() => api.publishMessage(preview.command));
    if (!result) return;
    toast.success(t("messages.sent", { count: result.message.recipientCount }));
    previous.current = null;
    setPreview(null);
    setDraft(EMPTY_DRAFT);
    onSent();
  };
  return (
    <>
      <form className="card message-composer" onSubmit={prepare}>
        <h2 className="card__title">{t("messages.compose")}</h2>
        <p className="card__desc">选择收件人和有效期，填写内容后先预览再发送。</p>
        <div className="grid grid--2">
          <Field label={t("messages.scope")}>
            {(id) => (
              <select
                id={id}
                className="input"
                value={draft.scope}
                onChange={(event) => set("scope", event.target.value as MessageDraft["scope"])}
              >
                <option value="selected">{t("messages.scopeSelected")}</option>
                <option value="all">{t("messages.scopeAll")}</option>
              </select>
            )}
          </Field>
          <Field label={t("messages.lifetime")}>
            {(id) => (
              <select
                id={id}
                className="input"
                value={draft.lifetimeHours}
                onChange={(event) => set("lifetimeHours", Number(event.target.value))}
              >
                <option value={1}>{t("messages.oneHour")}</option>
                <option value={24}>{t("messages.oneDay")}</option>
                <option value={168}>{t("messages.oneWeek")}</option>
                <option value={720}>{t("messages.oneMonth")}</option>
              </select>
            )}
          </Field>
        </div>
        {draft.scope === "selected" ? (
          <fieldset className="recipient-list">
            <legend>{t("messages.recipients")}</legend>
            {terminals.length ? (
              terminals.map((terminal) => (
                <label key={terminal.id} className="recipient-option">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(terminal.id)}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        selectedIds: event.target.checked
                          ? [...current.selectedIds, terminal.id]
                          : current.selectedIds.filter((id) => id !== terminal.id),
                      }))
                    }
                  />
                  <span className="recipient-option__text">
                    <TerminalIp ip={terminal.ipAddress} />
                    <span className="muted">
                      {terminalOsLabel(terminal.platform, terminal.osVersion)} /{" "}
                      {terminal.appVersion} · {terminal.id}
                    </span>
                  </span>
                  <Pill tone={terminal.online ? "success" : undefined}>
                    {t(terminal.online ? "terminals.online" : "terminals.offline")}
                  </Pill>
                </label>
              ))
            ) : (
              <p className="muted">{t("terminals.empty")}</p>
            )}
          </fieldset>
        ) : (
          <Notice>{t("messages.broadcastHint", { count: terminals.length })}</Notice>
        )}
        <Field label={t("messages.titleField")}>
          {(id) => (
            <input
              id={id}
              className="input"
              maxLength={120}
              value={draft.title}
              onChange={(event) => set("title", event.target.value)}
              required
            />
          )}
        </Field>
        <Field label={t("messages.bodyField")} hint={t("messages.bodyHint")}>
          {(id) => (
            <textarea
              id={id}
              className="textarea message-input"
              maxLength={4000}
              value={draft.body}
              onChange={(event) => set("body", event.target.value)}
              required
            />
          )}
        </Field>
        <div className="dialog__actions">
          <button type="submit" className="btn btn--primary" disabled={busy || !terminals.length}>
            <Send size={14} />
            {t("messages.preview")}
          </button>
        </div>
      </form>
      <Dialog
        open={preview !== null}
        closeDisabled={busy}
        title={t("messages.previewTitle")}
        onClose={() => {
          if (!busy) setPreview(null);
        }}
      >
        {preview ? (
          <>
            <p>{t("messages.previewRecipients", { count: preview.recipientCount })}</p>
            <p className="muted">
              {t("messages.expiresAt")}: {formatDateTime(preview.command.expiresAt, dateLocale)}
            </p>
            <section className="message-preview">
              <h3>{preview.command.title}</h3>
              <p>{preview.command.body}</p>
            </section>
            <Notice>{t("messages.deliveryHint")}</Notice>
            <div className="dialog__actions">
              <button
                type="button"
                className="btn"
                onClick={() => setPreview(null)}
                disabled={busy}
              >
                {t("common.cancel")}
              </button>
              <button type="button" className="btn btn--primary" onClick={publish} disabled={busy}>
                {t("messages.send")}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>
    </>
  );
}
