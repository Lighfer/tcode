import { useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api/endpoints.js";
import { Dialog } from "../components/Dialog.js";
import { useToast } from "../components/Toast.js";
import { Field, Notice } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useI18n } from "../i18n/index.js";
import { isValidConfigKey, parseJson, prettyJson } from "../lib/jsonText.js";

export interface ConfigDraft {
  /** 编辑既有配置项时为其键名；新增时为 null。 */
  editingKey: string | null;
  value: unknown;
}

interface ConfigEditorProps {
  draft: ConfigDraft | null;
  onClose: () => void;
  onSaved: () => void;
}

function ConfigForm({
  draft,
  onClose,
  onSaved,
}: { draft: ConfigDraft } & Omit<ConfigEditorProps, "draft">) {
  const { t } = useI18n();
  const toast = useToast();
  const { busy, run } = useAction();
  const [key, setKey] = useState(draft.editingKey ?? "");
  const [valueText, setValueText] = useState(draft.editingKey ? prettyJson(draft.value) : "");
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseJson(valueText);
    if (!isValidConfigKey(key)) return setProblem(t("config.keyHint"));
    if (!parsed.ok) return setProblem(t("config.invalidJson"));
    setProblem(null);
    const saved = await run(() => api.setConfig(key, parsed.value));
    if (saved) {
      toast.success(t("config.saved", { key }));
      onSaved();
    }
  };

  return (
    <form className="card__body" onSubmit={submit}>
      <Field label={t("config.key")} hint={t("config.keyHint")}>
        {(id) => (
          <input
            id={id}
            className="input mono"
            value={key}
            disabled={draft.editingKey !== null}
            autoFocus={draft.editingKey === null}
            onChange={(event) => setKey(event.target.value)}
          />
        )}
      </Field>
      <Field label={t("config.value")} hint={t("config.valueHint")}>
        {(id) => (
          <textarea
            id={id}
            className="textarea"
            rows={8}
            spellCheck={false}
            value={valueText}
            onChange={(event) => setValueText(event.target.value)}
          />
        )}
      </Field>
      {problem ? <Notice tone="danger">{problem}</Notice> : null}
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          {t("common.cancel")}
        </button>
        <button
          type="submit"
          className="btn btn--primary"
          disabled={busy || valueText.trim() === ""}
        >
          {t("common.save")}
        </button>
      </div>
    </form>
  );
}

export function ConfigEditor({ draft, onClose, onSaved }: ConfigEditorProps) {
  const { t } = useI18n();
  const title = draft?.editingKey
    ? t("config.editTitle", { key: draft.editingKey })
    : t("config.newTitle");
  return (
    <Dialog open={draft !== null} title={title} onClose={onClose}>
      {draft ? <ConfigForm draft={draft} onClose={onClose} onSaved={onSaved} /> : null}
    </Dialog>
  );
}
