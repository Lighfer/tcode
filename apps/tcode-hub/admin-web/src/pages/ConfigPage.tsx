import { Pencil, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { api } from "../api/endpoints.js";
import type { ConfigState } from "../api/types.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { useI18n } from "../i18n/index.js";
import { compactJson, prettyJson } from "../lib/jsonText.js";
import { ConfigEditor, type ConfigDraft } from "./ConfigEditor.js";

interface ConfigRow {
  key: string;
  value: unknown;
  overridden: boolean;
}

function toRows({ defaults, overrides }: ConfigState): ConfigRow[] {
  const keys = [...new Set([...Object.keys(defaults), ...Object.keys(overrides)])].sort();
  return keys.map((key) => {
    const overridden = key in overrides;
    return { key, value: overridden ? overrides[key] : defaults[key], overridden };
  });
}

export function ConfigPage() {
  const { t } = useI18n();
  const toast = useToast();
  const state = useAsync(api.config);
  const { run } = useAction();
  const { confirm, dialog } = useConfirm();
  const [draft, setDraft] = useState<ConfigDraft | null>(null);

  const reset = (key: string) =>
    confirm({
      title: t("config.resetTitle"),
      message: t("config.resetMessage", { key }),
      confirmLabel: t("common.reset"),
      onConfirm: async () => {
        if (await run(() => api.unsetConfig(key))) {
          toast.success(t("config.resetDone", { key }));
          state.reload();
        }
      },
    });

  return (
    <PageFrame
      title={t("config.title")}
      subtitle={t("config.subtitle")}
      actions={
        <>
          <RefreshButton loading={state.loading} onClick={state.reload} />
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setDraft({ editingKey: null, value: undefined })}
          >
            <Plus size={14} />
            {t("config.add")}
          </button>
        </>
      }
    >
      <AsyncView state={state}>
        {(config) => {
          const rows = toRows(config);
          return (
            <div className="panel panel--grow">
              <div className="panel__scroll">
                {rows.length === 0 ? (
                  <div className="empty">{t("config.empty")}</div>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t("config.key")}</th>
                        <th>{t("config.value")}</th>
                        <th>{t("config.source")}</th>
                        <th className="cell-actions">{t("common.actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.key}>
                          <td className="mono">{row.key}</td>
                          <td className="cell-path mono truncate" title={prettyJson(row.value)}>
                            {compactJson(row.value)}
                          </td>
                          <td>
                            <Pill tone={row.overridden ? "warning" : undefined}>
                              {row.overridden
                                ? t("config.sourceOverride")
                                : t("config.sourceDefault")}
                            </Pill>
                          </td>
                          <td className="cell-actions">
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm btn--icon"
                              aria-label={t("common.edit")}
                              title={t("common.edit")}
                              onClick={() => setDraft({ editingKey: row.key, value: row.value })}
                            >
                              <Pencil size={14} />
                            </button>
                            {row.overridden ? (
                              <button
                                type="button"
                                className="btn btn--ghost btn--sm btn--icon"
                                aria-label={t("common.reset")}
                                title={t("common.reset")}
                                onClick={() => reset(row.key)}
                              >
                                <RotateCcw size={14} />
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          );
        }}
      </AsyncView>
      <ConfigEditor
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
