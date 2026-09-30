import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api/endpoints.js";
import type { ProviderPresetApiType, ProviderPresetEntry } from "../api/types.js";
import { Dialog } from "../components/Dialog.js";
import { useToast } from "../components/Toast.js";
import { Field, Notice } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useI18n } from "../i18n/index.js";
import type { MessageKey } from "../i18n/zh.js";
import {
  buildPresetPayload,
  emptyPresetForm,
  formFromPreset,
  parseModelIdsText,
  PRESET_API_TYPE_LABELS,
  PRESET_API_TYPES,
  type PresetFormIssue,
  type PresetFormValues,
} from "../lib/presetForm.js";

/** 新增时 `preset` 为 null，编辑时为待改的既有配置。 */
export interface PresetDraft {
  preset: ProviderPresetEntry | null;
}

interface PresetEditorProps {
  draft: PresetDraft | null;
  onClose: () => void;
  onSaved: () => void;
}

function PresetKeyField({
  preset,
  values,
  onChange,
}: {
  preset: ProviderPresetEntry | null;
  values: PresetFormValues;
  onChange: (partial: Partial<PresetFormValues>) => void;
}) {
  const { t } = useI18n();
  const keyStored = preset?.hasApiKey === true;
  return (
    <>
      <Field
        label={t("presets.apiKey")}
        hint={keyStored ? t("presets.apiKeyKeep") : t("presets.apiKeyNew")}
      >
        {(id) => (
          <input
            id={id}
            className="input mono"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            value={values.apiKey}
            disabled={values.clearApiKey}
            onChange={(event) => onChange({ apiKey: event.target.value })}
          />
        )}
      </Field>
      {keyStored ? (
        <label className="check">
          <input
            type="checkbox"
            checked={values.clearApiKey}
            onChange={(event) => onChange({ clearApiKey: event.target.checked, apiKey: "" })}
          />
          {t("presets.apiKeyClear")}
        </label>
      ) : null}
      <Notice tone="warning">{t("presets.warning")}</Notice>
    </>
  );
}

function PresetForm({
  preset,
  onClose,
  onSaved,
}: { preset: ProviderPresetEntry | null } & Omit<PresetEditorProps, "draft">) {
  const { t } = useI18n();
  const toast = useToast();
  const { busy, run } = useAction();
  const [values, setValues] = useState<PresetFormValues>(() =>
    preset ? formFromPreset(preset) : emptyPresetForm(),
  );
  const [issue, setIssue] = useState<PresetFormIssue | null>(null);
  const modelIds = useMemo(() => parseModelIdsText(values.modelIdsText), [values.modelIdsText]);
  const defaultModelId = modelIds.includes(values.defaultModelId)
    ? values.defaultModelId
    : (modelIds[0] ?? "");
  const patch = (partial: Partial<PresetFormValues>) =>
    setValues((current) => ({ ...current, ...partial }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const built = buildPresetPayload(values);
    if (!built.ok) return setIssue(built.issue);
    setIssue(null);
    const saved = await run(() =>
      preset
        ? api.updateProviderPreset(preset.id, built.payload)
        : api.createProviderPreset(built.payload),
    );
    if (saved) {
      toast.success(t("presets.saved", { name: saved.preset.name }));
      onSaved();
    }
  };

  return (
    <form className="card__body" onSubmit={submit}>
      <Field label={t("presets.name")} hint={t("presets.nameHint")}>
        {(id) => (
          <input
            id={id}
            className="input"
            value={values.name}
            autoFocus={preset === null}
            onChange={(event) => patch({ name: event.target.value })}
          />
        )}
      </Field>
      <Field label={t("presets.apiType")}>
        {(id) => (
          <select
            id={id}
            className="input"
            value={values.apiType}
            onChange={(event) => patch({ apiType: event.target.value as ProviderPresetApiType })}
          >
            {PRESET_API_TYPES.map((apiType) => (
              <option key={apiType} value={apiType}>
                {PRESET_API_TYPE_LABELS[apiType]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t("presets.baseUrl")} hint={t("presets.baseUrlHint")}>
        {(id) => (
          <input
            id={id}
            className="input mono"
            inputMode="url"
            spellCheck={false}
            value={values.baseUrl}
            onChange={(event) => patch({ baseUrl: event.target.value })}
          />
        )}
      </Field>
      <Field label={t("presets.models")} hint={t("presets.modelsHint")}>
        {(id) => (
          <textarea
            id={id}
            className="textarea"
            rows={4}
            spellCheck={false}
            value={values.modelIdsText}
            onChange={(event) => patch({ modelIdsText: event.target.value })}
          />
        )}
      </Field>
      <Field label={t("presets.defaultModel")}>
        {(id) => (
          <select
            id={id}
            className="input mono"
            value={defaultModelId}
            disabled={modelIds.length === 0}
            onChange={(event) => patch({ defaultModelId: event.target.value })}
          >
            {modelIds.map((modelId) => (
              <option key={modelId} value={modelId}>
                {modelId}
              </option>
            ))}
          </select>
        )}
      </Field>
      <PresetKeyField preset={preset} values={values} onChange={patch} />
      {issue ? (
        <Notice tone="danger">{t(`presets.issue.${issue}` satisfies MessageKey)}</Notice>
      ) : null}
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          {t("common.cancel")}
        </button>
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {t("common.save")}
        </button>
      </div>
    </form>
  );
}

export function PresetEditor({ draft, onClose, onSaved }: PresetEditorProps) {
  const { t } = useI18n();
  const title = draft?.preset
    ? t("presets.editTitle", { name: draft.preset.name })
    : t("presets.newTitle");
  return (
    <Dialog open={draft !== null} title={title} onClose={onClose}>
      {draft ? <PresetForm preset={draft.preset} onClose={onClose} onSaved={onSaved} /> : null}
    </Dialog>
  );
}
