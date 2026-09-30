import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../api/endpoints.js";
import type { ProviderPresetEntry } from "../api/types.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Notice, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { useI18n } from "../i18n/index.js";
import { formatDateTime } from "../lib/format.js";
import { PRESET_API_TYPE_LABELS } from "../lib/presetForm.js";
import { PresetEditor, type PresetDraft } from "./PresetEditor.js";

function PresetKeyCell({ preset }: { preset: ProviderPresetEntry }) {
  const { t } = useI18n();
  if (!preset.hasApiKey) return <Pill>{t("presets.keyNone")}</Pill>;
  return (
    <>
      <Pill tone="warning">{t("presets.keySet")}</Pill>
      {preset.apiKeyHint ? <span className="mono muted"> {preset.apiKeyHint}</span> : null}
    </>
  );
}

export function PresetsPage() {
  const { t, dateLocale } = useI18n();
  const toast = useToast();
  const state = useAsync(api.providerPresets);
  const { run } = useAction();
  const { confirm, dialog } = useConfirm();
  const [draft, setDraft] = useState<PresetDraft | null>(null);

  const remove = ({ id, name }: ProviderPresetEntry) =>
    confirm({
      title: t("presets.deleteTitle"),
      message: t("presets.deleteMessage", { name }),
      confirmLabel: t("common.delete"),
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.deleteProviderPreset(id))) {
          toast.success(t("presets.deleted", { name }));
          state.reload();
        }
      },
    });

  return (
    <PageFrame
      title={t("presets.title")}
      subtitle={t("presets.subtitle")}
      actions={
        <>
          <RefreshButton loading={state.loading} onClick={state.reload} />
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setDraft({ preset: null })}
          >
            <Plus size={14} />
            {t("presets.add")}
          </button>
        </>
      }
    >
      <Notice tone="warning">{t("presets.warning")}</Notice>
      <AsyncView state={state}>
        {({ presets }) => (
          <div className="panel panel--grow">
            <div className="panel__scroll">
              {presets.length === 0 ? (
                <div className="empty">{t("presets.empty")}</div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("presets.name")}</th>
                      <th>{t("presets.apiType")}</th>
                      <th>{t("presets.baseUrl")}</th>
                      <th>{t("presets.models")}</th>
                      <th>{t("presets.apiKey")}</th>
                      <th>{t("common.updatedAt")}</th>
                      <th className="cell-actions">{t("common.actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {presets.map((preset, index) => (
                      <tr key={preset.id}>
                        <td>
                          {preset.name}
                          {index === 0 ? (
                            <>
                              {" "}
                              <Pill tone="success">{t("presets.primary")}</Pill>
                            </>
                          ) : null}
                        </td>
                        <td>{PRESET_API_TYPE_LABELS[preset.apiType]}</td>
                        <td className="cell-path mono truncate" title={preset.baseUrl}>
                          {preset.baseUrl}
                        </td>
                        <td title={preset.modelIds.join("\n")}>
                          {t("presets.modelSummary", {
                            count: preset.modelIds.length,
                            model: preset.defaultModelId,
                          })}
                        </td>
                        <td>
                          <PresetKeyCell preset={preset} />
                        </td>
                        <td>{formatDateTime(preset.updatedAt, dateLocale)}</td>
                        <td className="cell-actions">
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm btn--icon"
                            aria-label={t("common.edit")}
                            title={t("common.edit")}
                            onClick={() => setDraft({ preset })}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm btn--icon"
                            aria-label={t("common.delete")}
                            title={t("common.delete")}
                            onClick={() => remove(preset)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </AsyncView>
      <PresetEditor
        draft={draft}
        onClose={() => setDraft(null)}
        onSaved={() => {
          setDraft(null);
          state.reload();
        }}
      />
      {dialog}
    </PageFrame>
  );
}
